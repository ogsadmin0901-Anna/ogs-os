import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { buildDirectMessage } from "@/lib/agent/message-format";
import { chatText, INBOX_WINDOW_HOURS, pendingConversation } from "@/lib/agent/inbox-model";
import { ATTACHMENT_SELECT, toAttachmentRefs, type AgentAttachmentRef } from "@/lib/agent/attachments-model";
import { sendMessage } from "@/actions/chat";
import { publishTyping } from "@/lib/chat-typing";
import { resolveTypingLabel } from "@/lib/chat-typing-model";

// Hộp thư bot trợ lý: ai nhắn riêng cho bot trong chat OS thì máy chạy bot đọc ở đây (GET /inbox) rồi trả lời (POST /inbox/:id/reply).
// Chỉ cuộc nhắn riêng (DM) giữa bot và 1 người thật còn hoạt động; tin trong thread và kênh nhóm bỏ qua. Tin chờ kèm danh sách tệp
// (`attachments` — ảnh hoá đơn / chuyển khoản…); bot tải bằng GET /attachments/:id.

/** Số cuộc nhắn riêng tối đa trả mỗi lượt (máy chạy bot trả lời lần lượt). */
const CONVERSATIONS_LIMIT = 10;
/** Số tin gần nhất đọc mỗi cuộc (đủ cho tin chờ + lịch sử). */
const MESSAGES_PER_CHANNEL = 30;

export interface InboxConversation {
  channelId: string;
  from: { name: string; username: string };
  /** Tin chờ trả lời, cũ → mới. */
  pending: { id: string; text: string; createdAt: string; attachments: AgentAttachmentRef[] }[];
  /** Tin trước đó (ngữ cảnh), cũ → mới. */
  history: { fromBot: boolean; text: string; createdAt: string }[];
}

export async function loadInbox(session: AuthzSession): Promise<InboxConversation[]> {
  const botId = session.user.id;
  const now = new Date();
  const since = new Date(now.getTime() - INBOX_WINDOW_HOURS * 3_600_000);
  const channels = await db.chatChannel.findMany({
    where: { type: "DM", members: { some: { userId: botId } }, messages: { some: { createdAt: { gte: since }, authorId: { not: botId }, parentId: null } } },
    orderBy: { updatedAt: "desc" },
    take: CONVERSATIONS_LIMIT * 5,
    select: {
      id: true,
      members: { select: { user: { select: { id: true, name: true, username: true, locked: true, agentTokens: { select: { id: true }, take: 1 } } } } },
      messages: { where: { parentId: null }, orderBy: { createdAt: "desc" }, take: MESSAGES_PER_CHANNEL, select: { id: true, authorId: true, content: true, createdAt: true, attachments: ATTACHMENT_SELECT } },
    },
  });
  const text = chatText;
  return channels
    .flatMap((ch): InboxConversation[] => {
      // Đúng 1–1: bot + 1 người thật; tin của ai khác (không thể có trong DM) thì bỏ.
      if (ch.members.length !== 2) return [];
      const other = ch.members.find((m) => m.user.id !== botId)?.user;
      if (!other || other.locked || other.agentTokens.length > 0) return [];
      const messages = ch.messages.filter((m) => m.authorId === botId || m.authorId === other.id);
      const conv = pendingConversation(messages, botId, now);
      if (!conv) return [];
      return [
        {
          channelId: ch.id,
          from: { name: other.name, username: other.username },
          pending: conv.pending.map((m) => ({ id: m.id, text: text(m.content), createdAt: m.createdAt.toISOString(), attachments: toAttachmentRefs(m.attachments) })),
          history: conv.history.map((m) => ({ fromBot: m.authorId === botId, text: text(m.content), createdAt: m.createdAt.toISOString() })),
        },
      ];
    })
    .slice(0, CONVERSATIONS_LIMIT);
}

/** Bot trả lời trong 1 cuộc nhắn riêng của chính nó (kênh DM bot là thành viên). Chữ thường, tối đa 6000 ký tự. */
export async function replyInInbox(session: AuthzSession, channelId: string, text: string) {
  let content: string;
  try {
    content = buildDirectMessage(text);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Tin nhắn không hợp lệ");
  }
  const channel = await db.chatChannel.findFirst({
    where: { id: channelId, type: "DM", members: { some: { userId: session.user.id } } },
    select: { id: true, _count: { select: { members: true } } },
  });
  if (!channel || channel._count.members !== 2) throw new AgentApiError(404, "Không thấy cuộc nhắn riêng này của bot");
  const message = await sendMessage({ channelId: channel.id, content });
  return { channelId: channel.id, messageId: message.id, createdAt: message.createdAt.toISOString() };
}

/**
 * Bot báo đang làm gì trong cuộc nhắn riêng của nó hoặc trong kênh nhóm nó là thành viên (Agent CSKH) ("đang xem số liệu…", "đang
 * soạn…") — người nhắn thấy ngay trong khung chat trong lúc chờ. Dùng chung mọi bot: `status` có sẵn (thinking / reading / composing /
 * off) hoặc `label` tự đặt (≤ 60 ký tự). Tự tắt sau 30 giây nếu không báo lại, hoặc khi tin trả lời của bot tới.
 */
export async function setInboxTyping(session: AuthzSession, channelId: string, input: { status?: unknown; label?: unknown }) {
  let label: string | null;
  try {
    label = resolveTypingLabel(input);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Trạng thái không hợp lệ");
  }
  // DM: đúng 1–1 (bot + 1 người); kênh nhóm: bot là thành viên.
  const channel = await db.chatChannel.findFirst({
    where: { id: channelId, members: { some: { userId: session.user.id } } },
    select: { id: true, type: true, _count: { select: { members: true } } },
  });
  if (!channel || (channel.type === "DM" && channel._count.members !== 2)) {
    throw new AgentApiError(404, "Không thấy cuộc nhắn riêng hay kênh nhóm này của bot");
  }
  const bot = await db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true } });
  if (!bot) throw new AgentApiError(404, "Không thấy bot");
  await publishTyping(channel.id, bot, label);
  return { channelId: channel.id, label };
}
