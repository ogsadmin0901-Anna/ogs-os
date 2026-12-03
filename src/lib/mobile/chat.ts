import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  createDM,
  deleteMessage,
  editMessage,
  getChannel,
  getChannels,
  getChatUsers,
  getMessages,
  getThreadMessages,
  getUnreadCounts,
  markAsRead,
  sendMessage,
  toggleReaction,
} from "@/actions/chat";
import { requestChatUpload } from "@/actions/chat-attachments";
import { canAccessChannel, requireChannelAccess } from "@/lib/chat-access";
import { presignChatView } from "@/lib/chat-attachments-server";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { MobileApiError } from "@/lib/mobile/api";
import { MOBILE_ERROR } from "@/lib/mobile/errors";
import {
  buildConversations,
  conversationTitle,
  filterChatUsers,
  toMobileMessage,
  type LastMessageRow,
  type MobileChannelType,
  type MobileChatUser,
  type MobileConversation,
  type MobileMessage,
  type MobileMessageEdit,
  type MobileReaction,
} from "@/lib/mobile/chat-model";

// Chat cho Ogs OS App (EXC-1436). Chạy TRONG runAsMobileUser (lib/mobile/api.ts) nên mọi server action chat gọi ở đây kiểm quyền
// y như Web (requireAuth → người dùng app; requireChannelAccess: PUBLIC → mọi người, PRIVATE / DM → thành viên). Không viết lại
// luật — chỉ đổi dạng dữ liệu (lib/mobile/chat-model.ts).

/** Tin cuối (tin gốc, không tính trả lời trong luồng) của từng kênh — 1 truy vấn, mỗi kênh đi đúng index (channelId, createdAt). */
async function loadLastMessages(channelIds: string[]): Promise<LastMessageRow[]> {
  if (channelIds.length === 0) return [];
  return db.$queryRaw<LastMessageRow[]>`
    SELECT c.id AS "channelId", m.id, m.content, m."createdAt", m."authorId", u.name AS "authorName",
           (SELECT array_agg(a.kind::text ORDER BY a."createdAt") FROM chat_attachment a WHERE a."messageId" = m.id) AS kinds
      FROM unnest(${channelIds}::text[]) AS c(id)
      CROSS JOIN LATERAL (
        SELECT mm.id, mm.content, mm."createdAt", mm."authorId"
          FROM chat_message mm
         WHERE mm."channelId" = c.id AND mm."parentId" IS NULL
         ORDER BY mm."createdAt" DESC
         LIMIT 1
      ) m
      JOIN "user" u ON u.id = m."authorId"`;
}

export async function listConversations(session: AuthSession): Promise<MobileConversation[]> {
  const [channels, unread] = await Promise.all([getChannels(), getUnreadCounts()]);
  const last = await loadLastMessages(channels.map((c) => c.id));
  return buildConversations(channels, unread, last, session.user.id);
}

export interface MobileConversationDetail {
  id: string;
  type: MobileChannelType;
  title: string;
  description: string | null;
  memberCount: number;
  members: { id: string; name: string; avatarUrl: string | null }[];
}

/** Mở 1 hội thoại (như Web: kênh công khai → tự thành thành viên). Không có quyền → 403. */
export async function conversationDetail(session: AuthSession, channelId: string): Promise<MobileConversationDetail> {
  const channel = await getChannel(channelId);
  if (!channel) throw new MobileApiError(404, MOBILE_ERROR.NOT_FOUND);
  return {
    id: channel.id,
    type: channel.type,
    title: conversationTitle(channel, session.user.id),
    description: channel.description,
    memberCount: channel.members.length,
    members: channel.members.map((m) => ({ id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl })),
  };
}

const PAGE_SIZE = 30;

/** Tin gốc mới nhất trước (`before` = ISO của tin cũ nhất đang có → trang cũ hơn). */
export async function listMessages(channelId: string, before: string | null): Promise<{ messages: MobileMessage[]; hasMore: boolean }> {
  const rows = await getMessages(channelId, before ?? undefined, PAGE_SIZE);
  return { messages: rows.map(toMobileMessage), hasMore: rows.length === PAGE_SIZE };
}

export async function threadMessages(parentId: string): Promise<{ parent: MobileMessage | null; replies: MobileMessage[] }> {
  const { parent, replies } = await getThreadMessages(parentId);
  return { parent: parent ? toMobileMessage(parent) : null, replies: replies.map(toMobileMessage) };
}

function attachmentInputs(raw: unknown): { key: string; fileName: string }[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new MobileApiError(400, "Danh sách tệp không hợp lệ");
  return raw.map((item) => {
    const it = item as { key?: unknown; fileName?: unknown } | null;
    if (!it || typeof it.key !== "string" || typeof it.fileName !== "string") throw new MobileApiError(400, "Danh sách tệp không hợp lệ");
    return { key: it.key, fileName: it.fileName };
  });
}

/** Gửi tin (chữ / tệp đã tải lên / trả lời luồng) qua đúng sendMessage của Web — cùng kiểm tra, cùng realtime, cùng thông báo đẩy. */
export async function postMessage(session: AuthSession, channelId: string, body: Record<string, unknown>): Promise<MobileMessage> {
  const content = typeof body.content === "string" ? body.content : "";
  const parentId = typeof body.parentId === "string" && body.parentId ? body.parentId : undefined;
  const created = await sendMessage({ channelId, content, parentId, attachments: attachmentInputs(body.attachments) });
  const author = await db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, avatarUrl: true } });
  return toMobileMessage({ ...created, author: author ?? { id: session.user.id, name: session.user.name ?? "", avatarUrl: null } });
}

// ========== SỬA / XOÁ / CẢM XÚC (EXC-1465) ==========
// Gọi thẳng server action của Web (editMessage / deleteMessage / toggleReaction) → cùng luật quyền, cùng trigger Postgres phát
// sự kiện realtime edit_message / delete_message / reaction cho mọi máy (Web + app). Không viết lại luật ở đây.

/** Sửa tin của mình (`{ content }`). Tin của người khác → 403; tin đã xoá → 404; nội dung rỗng (tin không có tệp) → 400. */
export async function editMobileMessage(messageId: string, body: Record<string, unknown>): Promise<MobileMessageEdit> {
  if (typeof body.content !== "string") throw new MobileApiError(400, "Nội dung tin nhắn không hợp lệ");
  const row = await editMessage(messageId, body.content);
  return {
    id: row.id,
    channelId: row.channelId,
    parentId: row.parentId,
    content: row.content,
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
  };
}

/** Xoá tin (kèm các trả lời trong luồng + tệp) — người gửi, hoặc người quản lý Chat như Web. Người khác → 403. */
export async function deleteMobileMessage(messageId: string): Promise<{ id: string }> {
  await deleteMessage(messageId);
  return { id: messageId };
}

/**
 * Thả / bỏ cảm xúc (`{ emoji }`): chưa thả → thêm, đã thả → bỏ. Trả cả danh sách cảm xúc mới của tin để app khớp lại số đếm
 * (lượt bấm của người khác xen giữa cũng đúng). Không xem được kênh → 403; tin đã xoá → 404.
 */
export async function reactToMessage(
  messageId: string,
  body: Record<string, unknown>,
): Promise<{ added: boolean; reactions: MobileReaction[] }> {
  const emoji = typeof body.emoji === "string" ? body.emoji : "";
  const { added } = await toggleReaction(messageId, emoji);
  const reactions = await db.chatReaction.findMany({
    where: { messageId },
    select: { emoji: true, userId: true },
    orderBy: { createdAt: "asc" },
  });
  return { added, reactions };
}

// ========== TIN NHẮN RIÊNG MỚI (EXC-1465) ==========

const USER_QUERY_MAX = 100;

/** Người đang hoạt động để mở tin nhắn riêng (getChatUsers của Web: không gồm tài khoản bị khoá / admin hệ thống), bỏ chính mình. */
export async function listChatUsers(session: AuthSession, q: string | null): Promise<MobileChatUser[]> {
  const users = await getChatUsers();
  return filterChatUsers(users, (q ?? "").slice(0, USER_QUERY_MAX), session.user.id);
}

/** Mở tin nhắn riêng với 1 người (`{ userId }`) — đã có thì trả hội thoại cũ, không tạo trùng (createDM của Web). */
export async function openDirectMessage(session: AuthSession, body: Record<string, unknown>): Promise<MobileConversationDetail> {
  const channel = await createDM(typeof body.userId === "string" ? body.userId : "");
  return conversationDetail(session, channel.id);
}

/** Đánh dấu đã đọc (markAsRead). Kiểm quyền trước: hội thoại không được xem → 403 như các API khác. */
export async function readConversation(session: AuthSession, channelId: string): Promise<{ readAt: number | null }> {
  await requireChannelAccess(channelId, session.user.id);
  return { readAt: await markAsRead(channelId) };
}

export async function requestUpload(channelId: string, body: Record<string, unknown>) {
  const fileName = typeof body.fileName === "string" ? body.fileName : "";
  const fileSize = typeof body.fileSize === "number" ? body.fileSize : Number.NaN;
  return requestChatUpload(channelId, { fileName, fileSize });
}

/** Link xem / tải 1 tệp chat (ký ngắn hạn ≥ 60 phút) — cùng luật đọc như /api/chat/attachments/<id>. Không có quyền = không tồn tại. */
export async function attachmentUrl(session: AuthSession, id: string, download: boolean): Promise<{ url: string }> {
  const file = isId(id)
    ? await db.chatAttachment.findUnique({ where: { id }, select: { channelId: true, fileKey: true, fileName: true, mimeType: true } })
    : null;
  if (!file || !(await canAccessChannel(file.channelId, session.user.id))) throw new MobileApiError(404, "Tệp không tồn tại");
  return { url: await presignChatView(file, download) };
}

// ========== THIẾT BỊ (thông báo đẩy) ==========

const FCM_TOKEN_MAX = 512;

function fcmTokenOf(body: Record<string, unknown>): string {
  const token = typeof body.fcmToken === "string" ? body.fcmToken.trim() : "";
  if (!token || token.length > FCM_TOKEN_MAX || /\s/.test(token)) throw new MobileApiError(400, "Mã thiết bị không hợp lệ");
  return token;
}

/** Lưu mã FCM của máy cho người đang đăng nhập. Mã đã thuộc người khác (đổi tài khoản trên cùng máy) → chuyển sang người này. */
export async function registerDevice(session: AuthSession, body: Record<string, unknown>): Promise<{ ok: true }> {
  const fcmToken = fcmTokenOf(body);
  const platform = body.platform === "ios" ? "ios" : "android";
  try {
    await db.mobileDevice.upsert({
      where: { fcmToken },
      update: { userId: session.user.id, platform },
      create: { userId: session.user.id, fcmToken, platform },
    });
  } catch (err) {
    // 2 lần đăng ký cùng lúc cùng mã: lần sau thấy dòng của lần trước → coi như xong.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
  }
  return { ok: true };
}

/** Đăng xuất: xoá mã FCM của máy (chỉ dòng của chính mình). */
export async function unregisterDevice(session: AuthSession, body: Record<string, unknown>): Promise<{ ok: true }> {
  const fcmToken = fcmTokenOf(body);
  await db.mobileDevice.deleteMany({ where: { fcmToken, userId: session.user.id } });
  return { ok: true };
}
