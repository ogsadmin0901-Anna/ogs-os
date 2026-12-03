import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { buildDirectMessage } from "@/lib/agent/message-format";
import { chatText } from "@/lib/agent/inbox-model";
import { ATTACHMENT_SELECT, toAttachmentRefs, type AgentAttachmentRef } from "@/lib/agent/attachments-model";
import { GROUP_WINDOW_HOURS, oldestThreadsFirst, pendingThread } from "@/lib/agent/group-inbox-model";
import { sendMessage } from "@/actions/chat";

// Hộp thư nhóm của bot (Agent CSKH — docs/superpowers/specs/2026-11-13-cskh-agent-design.md): người hỏi trong kênh nhóm bot là thành
// viên → máy chạy bot đọc ở đây (GET /groups/inbox), trả lời TRONG CHUỖI của tin đó (POST /groups/:id/reply) hoặc bỏ qua tin không cần
// trả lời (POST /groups/:id/skip). Chuỗi = 1 tin gốc của người thật (không bot, không bị khoá) trong GROUP_WINDOW_HOURS giờ + các trả
// lời của nó. Không đụng kênh DM (đó là /inbox). Tin chờ kèm danh sách tệp (`attachments`); bot tải bằng GET /attachments/:id.

/** Số tin gốc gần nhất đọc mỗi lượt (trong GROUP_WINDOW_HOURS giờ, ở mọi kênh nhóm của bot). */
const ROOTS_SCAN_LIMIT = 300;
/** Số trả lời gần nhất đọc mỗi chuỗi (đủ cho tin chờ + lịch sử). */
const REPLIES_PER_THREAD = 100;

/** Người thật: không phải bot (user có agent token), không bị khoá. */
const HUMAN_AUTHOR: Prisma.UserWhereInput = { locked: false, agentTokens: { none: {} } };

interface Sender {
  name: string;
  username: string;
}

export interface GroupThread {
  channelId: string;
  channelName: string;
  rootId: string;
  /** Tin chờ, cũ → mới (có thể gồm cả tin gốc). */
  pending: { id: string; from: Sender; text: string; createdAt: string; attachments: AgentAttachmentRef[] }[];
  /** Tin trước đó trong chuỗi (gốc + trả lời), cũ → mới, tối đa 30. */
  history: { fromBot: boolean; from: Sender; text: string; createdAt: string }[];
}

export async function loadGroupInbox(session: AuthzSession): Promise<GroupThread[]> {
  const botId = session.user.id;
  const now = new Date();
  const since = new Date(now.getTime() - GROUP_WINDOW_HOURS * 3_600_000);
  const lineSelect = { id: true, authorId: true, content: true, createdAt: true, author: { select: { name: true, username: true } }, attachments: ATTACHMENT_SELECT } as const;
  const roots = await db.chatMessage.findMany({
    where: {
      parentId: null,
      createdAt: { gte: since },
      channel: { type: { not: "DM" }, members: { some: { userId: botId } } },
      author: HUMAN_AUTHOR,
    },
    orderBy: { createdAt: "desc" },
    take: ROOTS_SCAN_LIMIT,
    select: {
      ...lineSelect,
      channel: { select: { id: true, name: true } },
      // Chỉ tin của chính bot này + người thật; tin của bot khác / người bị khoá bỏ hẳn (không chờ, không làm lịch sử).
      replies: {
        where: { OR: [{ authorId: botId }, { author: HUMAN_AUTHOR }] },
        orderBy: { createdAt: "desc" },
        take: REPLIES_PER_THREAD,
        select: lineSelect,
      },
    },
  });
  if (roots.length === 0) return [];
  const skips = await db.agentChatSkip.findMany({
    where: { botId, rootId: { in: roots.map((r) => r.id) } },
    select: { rootId: true, skippedAt: true },
  });
  const skippedAt = new Map(skips.map((s) => [s.rootId, s.skippedAt]));

  type Line = (typeof roots)[number]["replies"][number];
  const threads = roots.flatMap((root) => {
    const found = pendingThread<Line>(root, root.replies, botId, skippedAt.get(root.id) ?? null, now);
    return found ? [{ root, ...found }] : [];
  });
  const from = (m: Line): Sender => ({ name: m.author.name, username: m.author.username });
  return oldestThreadsFirst(threads).map(({ root, pending, history }) => ({
    channelId: root.channel.id,
    channelName: root.channel.name ?? "",
    rootId: root.id,
    pending: pending.map((m) => ({ id: m.id, from: from(m), text: chatText(m.content), createdAt: m.createdAt.toISOString(), attachments: toAttachmentRefs(m.attachments) })),
    history: history.map((m) => ({ fromBot: m.authorId === botId, from: from(m), text: chatText(m.content), createdAt: m.createdAt.toISOString() })),
  }));
}

/** Kênh nhóm (không phải DM) bot là thành viên + `rootId` là tin gốc của đúng kênh đó; không thì 404. */
async function requireGroupThread(botId: string, channelId: string, rootId: string): Promise<{ channelId: string; rootId: string }> {
  const channel = await db.chatChannel.findFirst({
    where: { id: channelId, type: { not: "DM" }, members: { some: { userId: botId } } },
    select: { id: true },
  });
  if (!channel) throw new AgentApiError(404, "Không thấy kênh nhóm này của bot");
  const root = await db.chatMessage.findFirst({ where: { id: rootId, channelId: channel.id, parentId: null }, select: { id: true } });
  if (!root) throw new AgentApiError(404, "Không thấy tin gốc này trong kênh");
  return { channelId: channel.id, rootId: root.id };
}

/** Bot trả lời trong chuỗi `rootId` của 1 kênh nhóm nó là thành viên. Chữ thường, tối đa 6000 ký tự. */
export async function replyInGroupThread(session: AuthzSession, channelId: string, rootId: string, text: string) {
  let content: string;
  try {
    content = buildDirectMessage(text);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Tin nhắn không hợp lệ");
  }
  const thread = await requireGroupThread(session.user.id, channelId, rootId);
  const message = await sendMessage({ channelId: thread.channelId, content, parentId: thread.rootId });
  return { channelId: thread.channelId, rootId: thread.rootId, messageId: message.id, createdAt: message.createdAt.toISOString() };
}

/**
 * Bot bỏ qua chuỗi `rootId` (tin không cần trả lời: chào hỏi, cảm ơn, người với người nói chuyện) — ghi mốc bỏ qua = bây giờ; tin của
 * người viết sau mốc này lại thành tin chờ. Gọi lại chỉ dời mốc.
 */
export async function skipGroupThread(session: AuthzSession, channelId: string, rootId: string) {
  const botId = session.user.id;
  const thread = await requireGroupThread(botId, channelId, rootId);
  const skippedAt = new Date();
  await db.agentChatSkip.upsert({
    where: { botId_rootId: { botId, rootId: thread.rootId } },
    create: { botId, rootId: thread.rootId, skippedAt },
    update: { skippedAt },
  });
  return { channelId: thread.channelId, rootId: thread.rootId, skippedAt: skippedAt.toISOString() };
}
