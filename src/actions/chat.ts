"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { canViewProjectId, loadProjectAccess, readableProjectIds, readableProjectWhere } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import { cached } from "@/lib/cache";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { UNREAD_AS_OF_KEY } from "@/lib/realtime-events";
import { blockedProjectChannelIds, isChannelMember, loadChannel, readsViaProject, requireChannelAccess } from "@/lib/chat-access";
import {
  PURPOSE_MAX,
  RETENTION_NOTE_MAX,
  channelNoteError,
  cleanNote,
  effectiveKind,
  isPublicCompanyChannel,
} from "@/lib/chat/chat-channel-model";
import { getChatT } from "@/lib/chat/chat-locale-server";
import { CHAT_ATTACHMENT_ORDER, CHAT_ATTACHMENT_SELECT } from "@/lib/chat-attachments";
import { CHAT_MESSAGE_INCLUDE } from "@/lib/chat/chat-message-include";
import { chatAttachmentInputsSchema, deleteChatObjects, verifyChatUploads, type ChatUploadInput } from "@/lib/chat-attachments-server";
import { chatPeopleWhere } from "@/lib/system-users";
import { canShareConversation, canUsePublicChannels, visibleChannelsWhere } from "@/lib/review-accounts";
import { channelPeerIds, isReviewUser } from "@/lib/review-accounts-server";
import {
  CHANNEL_NAME_MAX,
  CHANNEL_NAME_REQUIRED_MESSAGE,
  CHANNEL_NAME_TOO_LONG_MESSAGE,
  channelRenameDeniedReason,
} from "@/lib/chat-channel-rename-model";
import { queueChatPush } from "@/lib/push/chat-push";
import { canManageChannelProject } from "@/lib/projects/project-chat-model";
import { channelDeleteDenial } from "@/lib/chat-channel-delete-model";

// Server actions are public endpoints: every id is checked at runtime (assertId — a filter object such as
// `{ not: "" }` in place of an id would match many rows) and free text goes through zod.
//
// Access rules:
//   - read / post / react: PUBLIC company channel → any signed-in user; project channel (OGS-37) → members + people who can view
//     the project; PRIVATE / DM → members only (requireChannelAccess).
//   - create a channel: anyone signed in.
//   - moderation = RBAC "chat.manage" (ADMIN always has it): delete any channel / message, add / remove members of any
//     channel. Without it: delete a channel = its creator only. Never delete a DM (lib/chat-channel-delete-model).
//   - rename a channel (EXC-1560): same as delete (creator or moderator); never a DM (lib/chat-channel-rename-model).
//   - members: DM → never add or remove anyone. Adding: a member, the creator or a moderator (anyone may join a
//     PUBLIC channel themselves). Removing someone else: the creator or a moderator. Removing yourself = leaving.
//   - edit own message / delete own message: the author, while they can still access the channel
//     (a moderator may delete any message).
//   - attachments (lib/chat-attachments.ts): uploaded straight to R2 with a presigned PUT (actions/chat-attachments,
//     same rule as posting), verified by sendMessage before they are attached; deleting a message / channel deletes
//     its R2 objects; viewing goes through /api/chat/attachments/<id> (same rule as reading).

const MESSAGE_MAX_LENGTH = 10_000;
const MESSAGES_PAGE_DEFAULT = 50;
const MESSAGES_PAGE_MAX = 100;
const EMOJI_MAX_LENGTH = 16; // ChatReaction.emoji VarChar(16)
const CATCH_UP_LIMIT = 200;

const idSchema = z.string().min(1).max(40);

const channelNameSchema = z
  .string()
  .trim()
  .min(1, CHANNEL_NAME_REQUIRED_MESSAGE)
  .max(CHANNEL_NAME_MAX, CHANNEL_NAME_TOO_LONG_MESSAGE);

const createChannelSchema = z.object({
  name: channelNameSchema,
  description: z.string().trim().max(500, "Mô tả tối đa 500 ký tự").nullish(),
  type: z.enum(["PUBLIC", "PRIVATE"]),
  // Độ dài kiểm bằng channelNoteError (câu báo theo ngôn ngữ); ở đây chỉ chặn chuỗi quá dài.
  purpose: z.string().max(PURPOSE_MAX * 2).nullish(),
  retentionNote: z.string().max(RETENTION_NOTE_MAX * 2).nullish(),
});

/** May be empty when the message carries files (sendMessageSchema / editMessage check that). */
const contentSchema = z.string().trim().max(MESSAGE_MAX_LENGTH, `Tin nhắn tối đa ${MESSAGE_MAX_LENGTH} ký tự`);

const sendMessageSchema = z
  .object({
    channelId: idSchema,
    content: contentSchema.default(""),
    parentId: idSchema.nullish(),
    attachments: chatAttachmentInputsSchema.default([]),
  })
  .refine((d) => d.content.length > 0 || d.attachments.length > 0, { message: "Tin nhắn không được để trống" });

// ========== ACCESS CONTROL ==========
// loadChannel / isChannelMember / requireChannelAccess: lib/chat-access (shared with the attachment actions + route).

/** Kiểm duyệt chat (RBAC "chat.manage"; ADMIN luôn qua — bypass trong can()). */
const canModerate = (session: AuthSession) => can(session.user.id, "chat.manage");

/** The user exists and is not locked (a target of add / DM). */
async function assertActiveTarget(userId: unknown): Promise<string> {
  const id = assertId(userId, "Mã người dùng");
  const user = await db.user.findUnique({ where: { id }, select: { locked: true } });
  if (!user || user.locked) throw new ActionError("Người dùng không tồn tại hoặc đã bị khoá");
  return id;
}

function parseCursor(cursor: unknown): Date | null {
  if (cursor === undefined || cursor === null || cursor === "") return null;
  const date = typeof cursor === "string" ? new Date(cursor) : null;
  if (!date || Number.isNaN(date.getTime())) throw new ActionError("Mốc thời gian không hợp lệ");
  return date;
}

// ========== CHANNELS ==========

export async function getChannels() {
  const session = await requireAuth();
  // Sidebar-friendly shape: minimal fields, DM peer derived client-side from members[].user.{id,name,role} (role: 09 Chat ẩn tin
  // nhắn riêng với bot — OGS-225). Tin cuối nạp riêng (lib/chat/chat-last-messages).
  // Tài khoản duyệt app (src/lib/review-accounts.ts): chỉ kênh mình tham gia, không có kênh công khai của công ty.
  const isReview = await isReviewUser(session.user.id);
  const visible = visibleChannelsWhere(session.user.id, isReview);
  // Kênh dự án (OGS-37): thêm kênh của dự án người xem XEM được (quyền dự án hiện có) dù chưa là thành viên kênh.
  const viaProject: Prisma.ChatChannelWhereInput[] = isReview
    ? []
    : [{ type: { not: "DM" }, project: { is: await readableProjectWhere(session) } }];
  const rows = await db.chatChannel.findMany({
    where: {
      OR: [...visible.OR, ...viaProject],
      // Tin nhắn riêng với tài khoản đã khoá: ẩn khỏi danh sách (web + app) — getUnreadCounts cũng bỏ qua. Tin cũ vẫn còn.
      // OGS-146: kênh của dự án thuộc space loại Dự án mà người xem thiếu quyền "Xem Dự án & Công việc" → ẩn (requireChannelAccess cũng chặn).
      NOT: [
        { type: "DM", members: { some: { userId: { not: session.user.id }, user: { locked: true } } } },
        ...(session.user.blockedSpaceTypes.length
          ? [{ project: { is: { space: { type: { in: [...session.user.blockedSpaceTypes] } } } } }]
          : []),
      ],
    },
    select: {
      id: true,
      name: true,
      description: true,
      type: true,
      kind: true,
      projectId: true,
      projectName: true,
      updatedAt: true,
      project: { select: { id: true, name: true, spaceId: true } },
      members: {
        select: { user: { select: { id: true, name: true, avatarUrl: true, role: true } } },
      },
      _count: { select: { members: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  // Thành viên kênh của dự án Riêng tư mình không xem được (EXC-1788): vẫn thấy kênh, không lộ tên dự án.
  // OGS-393: kèm mốc người xem tự ẩn hội thoại (`hiddenAt`) — danh sách Web + app bỏ hội thoại chưa có tin mới hơn mốc này
  // (lib/chat/chat-list-model isHiddenByUser).
  const [readable, hiddenRows] = await Promise.all([
    readableProjectIds(session, rows.map((r) => r.projectId)),
    db.channelMember.findMany({
      where: { userId: session.user.id, hiddenAt: { not: null } },
      select: { channelId: true, hiddenAt: true },
    }),
  ]);
  const hiddenAt = new Map(hiddenRows.map((h) => [h.channelId, h.hiddenAt]));
  return rows.map((r) => ({
    ...r,
    project: r.project && readable.has(r.project.id) ? r.project : null,
    hiddenAt: hiddenAt.get(r.id) ?? null,
  }));
}

/** Mã space có thật (chữ hoa) — nhận mã việc "<MÃ>-<số>" trong tin thành link (OGS-37). Chỉ mã, không lộ tên space. */
export async function getChatIssueKeys(): Promise<string[]> {
  await requireAuth();
  return cached("chat:space-keys", 60, async () => {
    const rows = await db.space.findMany({ select: { key: true } });
    return rows.map((r) => r.key.toUpperCase());
  });
}

/**
 * Kênh + thành viên + cờ `canModerate` (người xem có chat.manage — UI hiện nút gỡ / xoá của người khác) + dự án đang gắn (`project`)
 * và cờ `canManageProject` (đầu kênh cho chọn / đổi dự án — EXC-1561) + `canEditInfo` (sửa mục đích / quy tắc lưu — OGS-37).
 */
export async function getChannel(id: string) {
  const session = await requireAuth();
  const channel = await requireChannelAccess(id, session);
  // Kênh công khai: mở kênh = tham gia (như kênh chung của công ty). Trước đây chỉ người tạo là thành viên → header
  // "1 thành viên", người khác đọc / nhắn được nhưng không có số chưa đọc và không nhận thông báo của kênh.
  // Kênh dự án (OGS-37): người xem được dự án mở kênh = tham gia luôn (số chưa đọc, thông báo, tin realtime như thành viên).
  if (isPublicCompanyChannel(channel) || (await readsViaProject(channel, session))) await upsertMember(channel.id, session.user.id);
  const [row, moderator] = await Promise.all([
    db.chatChannel.findUnique({
      where: { id: channel.id },
      include: {
        members: { include: { user: { select: { id: true, name: true, role: true, avatarUrl: true, jobTitle: true } } }, orderBy: { createdAt: "asc" } },
        createdBy: { select: { id: true, name: true } },
        // Dự án đang gắn (EXC-1561) — ai xem được kênh VÀ xem được dự án thì thấy tên dự án (EXC-1788).
        project: { select: { id: true, name: true, spaceId: true } },
      },
    }),
    canModerate(session),
  ]);
  if (!row) return null;
  // Chọn / đổi / bỏ dự án ở đầu kênh: người tạo kênh hoặc người quản lý Chat, không cho DM (actions/project-chat setChannelProject).
  const canManageProject = canManageChannelProject({ type: row.type, createdById: row.createdById, me: session.user.id, moderator });
  // Dự án Riêng tư người xem không có quyền (EXC-1788) → không hiện tên dự án ở đầu kênh.
  const project = row.project && (await canViewProjectId(session, row.project.id)) ? row.project : null;
  const canEditInfo = await canEditChannelInfo(session, row, moderator);
  return { ...row, kind: effectiveKind(row), project, canModerate: moderator, canManageProject, canEditInfo };
}

/**
 * Sửa mục đích / quy tắc lưu (OGS-37 mục 8): kênh dự án → người SỬA được dự án; kênh công ty → giữ quyền hiện có (người tạo kênh hoặc
 * người quản lý Chat — như đổi tên); DM → không.
 */
async function canEditChannelInfo(
  session: AuthSession,
  channel: { type: string; createdById: string | null; projectId: string | null },
  moderator: boolean,
): Promise<boolean> {
  if (channel.type === "DM") return false;
  if (channel.projectId) {
    const ctx = await loadProjectAccess(session, channel.projectId).catch((err: unknown) => {
      if (err instanceof ActionError) return null;
      throw err;
    });
    return ctx?.canEdit ?? false;
  }
  return moderator || (channel.createdById !== null && channel.createdById === session.user.id);
}

const channelInfoSchema = z.strictObject({
  channelId: idSchema,
  purpose: z.string().max(PURPOSE_MAX * 2).nullish(),
  retentionNote: z.string().max(RETENTION_NOTE_MAX * 2).nullish(),
});

/** Sửa mục đích / quy tắc lưu của kênh (đầu kênh). Quy tắc lưu chỉ là ghi chú — không xoá tin nào. */
export async function updateChannelInfo(input: { channelId: string; purpose?: string | null; retentionNote?: string | null }) {
  const session = await requireAuth();
  const t = await getChatT();
  const data = parseInput(channelInfoSchema, input);
  const ch = await loadChannel(data.channelId);
  if (ch.type === "DM") throw new ActionError(t("errors.dmNoInfo"));
  const noteError = channelNoteError(data.purpose, data.retentionNote);
  if (noteError) throw new ActionError(t(`errors.${noteError}`));
  const moderator = ch.projectId ? false : await canModerate(session);
  if (!(await canEditChannelInfo(session, ch, moderator))) {
    throw new ActionError(t(ch.projectId ? "errors.noEditProjectChannel" : "errors.noEditChannel"));
  }
  // Không phải hoạt động mới → giữ mốc updatedAt (danh sách kênh xếp theo hoạt động gần nhất).
  const current = await db.chatChannel.findUnique({ where: { id: ch.id }, select: { updatedAt: true } });
  if (!current) throw new ActionError("Channel not found");
  const saved = await db.chatChannel.update({
    where: { id: ch.id },
    data: { purpose: cleanNote(data.purpose), retentionNote: cleanNote(data.retentionNote), updatedAt: current.updatedAt },
    select: { id: true, purpose: true, retentionNote: true },
  });
  revalidatePath(`/chat/${ch.id}`);
  return saved;
}

export async function createChannel(data: {
  name: string;
  description?: string;
  type: "PUBLIC" | "PRIVATE";
  purpose?: string | null;
  retentionNote?: string | null;
}) {
  const session = await requireAuth();
  const input = parseInput(createChannelSchema, data);
  const noteError = channelNoteError(input.purpose, input.retentionNote);
  if (noteError) throw new ActionError((await getChatT())(`errors.${noteError}`));
  // Tài khoản duyệt app (src/lib/review-accounts.ts) không tạo kênh công khai — mọi nhân viên sẽ thấy.
  if (input.type === "PUBLIC" && !canUsePublicChannels(await isReviewUser(session.user.id))) throw new ActionError("Forbidden");
  // Kênh tạo ở 09 Chat = kênh Công ty (OGS-37). Kênh dự án tạo ở tab Chat của dự án (actions/project-chat).
  const channel = await db.chatChannel.create({
    data: {
      name: input.name,
      description: input.description || null,
      type: input.type,
      kind: "company",
      purpose: cleanNote(input.purpose),
      retentionNote: cleanNote(input.retentionNote),
      createdById: session.user.id,
      members: { create: { userId: session.user.id } },
    },
  });
  revalidatePath("/chat");
  return channel;
}

export async function createDM(targetUserId: string) {
  const session = await requireAuth();
  const myId = session.user.id;
  const targetId = await assertActiveTarget(targetUserId);
  if (targetId === myId) throw new ActionError("Không thể nhắn tin riêng cho chính mình");
  // Nhân viên ↔ tài khoản duyệt app: không nhắn riêng (src/lib/review-accounts.ts).
  const [meIsReview, targetIsReview] = await Promise.all([isReviewUser(myId), isReviewUser(targetId)]);
  if (!canShareConversation(meIsReview, targetIsReview)) throw new ActionError("Forbidden");

  // Check if DM already exists between these 2 users
  const existing = await db.chatChannel.findFirst({
    where: {
      type: "DM",
      AND: [
        { members: { some: { userId: myId } } },
        { members: { some: { userId: targetId } } },
      ],
    },
  });
  if (existing) return existing;

  const channel = await db.chatChannel.create({
    data: {
      type: "DM",
      createdById: myId,
      members: { createMany: { data: [{ userId: myId }, { userId: targetId }] } },
    },
  });
  revalidatePath("/chat");
  return channel;
}

/**
 * Xoá hẳn nhóm (EXC-1562): tin nhắn, thành viên (cascade) và file trên R2 — không khôi phục được. Luật:
 * lib/chat-channel-delete-model (không xoá DM; người tạo / quản lý Chat; chặn nhóm đang nhận tin báo đơn / dịch vụ).
 * DB tự bắn channel_changed DELETE → mọi người dùng nhận `channel_deleted` (lib/chat-realtime-server).
 */
export async function deleteChannel(id: string) {
  const session = await requireAuth();
  const ch = await db.chatChannel.findUnique({
    where: { id: assertId(id, "Mã nhóm") },
    select: { id: true, type: true, name: true, createdById: true },
  });
  if (!ch) throw new ActionError("Nhóm không còn tồn tại");
  const moderator = ch.type !== "DM" && ch.createdById !== session.user.id ? await canModerate(session) : false;
  const denial = channelDeleteDenial(ch, { userId: session.user.id, moderator, retailRefs: [] });
  if (denial) throw new ActionError(denial);
  const files = await db.chatAttachment.findMany({ where: { channelId: ch.id }, select: { fileKey: true } });
  await db.chatChannel.delete({ where: { id: ch.id } });
  await deleteChatObjects(files.map((f) => f.fileKey));
  revalidatePath("/chat");
}

/**
 * Đổi tên kênh công khai / kênh riêng (EXC-1560). Quyền như xoá kênh; tin nhắn riêng bị từ chối. Không đăng dòng
 * thông báo vào kênh. Trigger chat_channel_notify (UPDATE OF name) báo các máy đang mở /chat tải lại danh sách kênh.
 */
export async function renameChannel(id: string, name: string): Promise<{ id: string; name: string }> {
  const session = await requireAuth();
  const ch = await loadChannel(id);
  const denied = channelRenameDeniedReason(ch, session.user.id, ch.type !== "DM" && (await canModerate(session)));
  if (denied) throw new ActionError(denied);
  const newName = parseInput(channelNameSchema, name);
  // Danh sách kênh xếp theo updatedAt (hoạt động gần nhất): đổi tên không phải hoạt động → giữ nguyên mốc cũ.
  const current = await db.chatChannel.findUnique({ where: { id: ch.id }, select: { updatedAt: true } });
  if (!current) throw new ActionError("Channel not found");
  await db.chatChannel.update({ where: { id: ch.id }, data: { name: newName, updatedAt: current.updatedAt } });
  revalidatePath("/chat");
  return { id: ch.id, name: newName };
}

// ========== MEMBERS ==========

async function upsertMember(channelId: string, userId: string): Promise<void> {
  await db.channelMember.upsert({
    where: { channelId_userId: { channelId, userId } },
    update: {},
    create: { channelId, userId },
  });
}

/** Self-join — PUBLIC channels only (private channels and DMs are invite-only). */
export async function joinChannel(channelId: string) {
  const session = await requireAuth();
  const ch = await loadChannel(channelId);
  if (!isPublicCompanyChannel(ch)) throw new ActionError("Chỉ tự tham gia được nhóm công khai");
  if (!canUsePublicChannels(await isReviewUser(session.user.id))) throw new ActionError("Forbidden");
  await upsertMember(ch.id, session.user.id);
  revalidatePath("/chat");
}

export async function addToChannel(channelId: string, userId: string) {
  const session = await requireAuth();
  const ch = await loadChannel(channelId);
  const targetId = assertId(userId, "Mã người dùng");
  if (ch.type === "DM") throw new ActionError("Không thể thêm thành viên vào tin nhắn riêng");

  const me = session.user.id;
  const [meIsReview, targetIsReview] = await Promise.all([isReviewUser(me), isReviewUser(targetId)]);
  // Nhân viên ↔ tài khoản duyệt app không chung kênh (src/lib/review-accounts.ts) — kể cả người quản lý Chat.
  if (!canShareConversation(meIsReview, targetIsReview)) throw new ActionError("Forbidden");
  const selfJoinPublic = isPublicCompanyChannel(ch) && targetId === me && canUsePublicChannels(meIsReview);
  const allowed =
    selfJoinPublic || ch.createdById === me || (await isChannelMember(ch.id, me)) || (await canModerate(session));
  if (!allowed) throw new ActionError("Chỉ thành viên của nhóm mới được thêm người vào nhóm");

  await assertActiveTarget(targetId);
  await upsertMember(ch.id, targetId);
  revalidatePath("/chat");
}

export async function leaveChannel(channelId: string) {
  const session = await requireAuth();
  const id = assertId(channelId, "Mã nhóm");
  await db.channelMember.deleteMany({ where: { channelId: id, userId: session.user.id } });
  revalidatePath("/chat");
}

export async function removeFromChannel(channelId: string, userId: string) {
  const session = await requireAuth();
  const ch = await loadChannel(channelId);
  const targetId = assertId(userId, "Mã người dùng");
  const me = session.user.id;

  if (targetId !== me) {
    if (ch.type === "DM") throw new ActionError("Không thể gỡ thành viên khỏi tin nhắn riêng");
    if (ch.createdById !== me && !(await canModerate(session))) {
      throw new ActionError("Chỉ người tạo nhóm hoặc người quản lý Chat mới được gỡ thành viên");
    }
  }
  await db.channelMember.deleteMany({ where: { channelId: ch.id, userId: targetId } });
  revalidatePath("/chat");
}

// ========== MESSAGES ==========

const messageInclude = CHAT_MESSAGE_INCLUDE;

export async function getMessages(channelId: string, cursor?: string, limit = MESSAGES_PAGE_DEFAULT) {
  const session = await requireAuth();
  const ch = await requireChannelAccess(channelId, session);
  const before = parseCursor(cursor);
  const take = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), MESSAGES_PAGE_MAX) : MESSAGES_PAGE_DEFAULT;

  return db.chatMessage.findMany({
    where: { channelId: ch.id, parentId: null, ...(before ? { createdAt: { lt: before } } : {}) }, // top-level only
    include: { ...messageInclude, _count: { select: { replies: true } } },
    orderBy: { createdAt: "desc" },
    take,
  });
}

/**
 * Realtime catch-up: top-level messages created at/after `since` (ISO), oldest
 * first — or the newest page when `since` is null. Capped at CATCH_UP_LIMIT
 * newest rows; `truncated` tells the client older rows in the range were left out.
 */
export async function getMessagesSince(channelId: string, since: string | null) {
  const session = await requireAuth();
  const sinceDate = parseCursor(since);
  const ch = await requireChannelAccess(channelId, session);

  const rows = await db.chatMessage.findMany({
    where: { channelId: ch.id, parentId: null, ...(sinceDate ? { createdAt: { gte: sinceDate } } : {}) },
    include: { ...messageInclude, _count: { select: { replies: true } } },
    orderBy: { createdAt: "desc" },
    take: CATCH_UP_LIMIT + 1,
  });
  const truncated = rows.length > CATCH_UP_LIMIT;
  return { messages: rows.slice(0, CATCH_UP_LIMIT).reverse(), truncated };
}

export async function getThreadMessages(parentId: string) {
  const session = await requireAuth();
  const id = assertId(parentId, "Mã tin nhắn");
  const parentMsg = await db.chatMessage.findUnique({
    where: { id },
    select: { channelId: true },
  });
  if (!parentMsg) throw new ActionError("Message not found");
  await requireChannelAccess(parentMsg.channelId, session);

  const [parent, replies] = await Promise.all([
    db.chatMessage.findUnique({ where: { id }, include: messageInclude }),
    db.chatMessage.findMany({ where: { parentId: id }, include: messageInclude, orderBy: { createdAt: "asc" } }),
  ]);
  return { parent, replies };
}

export interface SendMessageInput {
  channelId: string;
  content: string;
  parentId?: string;
  /** Files already uploaded with requestChatUpload (its key + fileName). */
  attachments?: ChatUploadInput[];
}

export async function sendMessage(data: SendMessageInput) {
  const session = await requireAuth();
  const input = parseInput(sendMessageSchema, data);
  const ch = await requireChannelAccess(input.channelId, session);

  // A reply must hang off a top-level message of THIS channel — otherwise it would show up in a thread of a
  // channel the sender cannot access (getThreadMessages lists replies by parentId).
  if (input.parentId) {
    const parent = await db.chatMessage.findUnique({
      where: { id: input.parentId },
      select: { channelId: true, parentId: true },
    });
    if (!parent || parent.channelId !== ch.id) throw new ActionError("Tin nhắn gốc không tồn tại trong nhóm này");
    if (parent.parentId) throw new ActionError("Không thể trả lời một tin nhắn trả lời");
  }

  // Every file: right channel folder, uploaded by this user, type/size/magic bytes (lib/chat-attachments-server).
  const files = await verifyChatUploads(ch.id, session.user.id, input.attachments);
  const base = Date.now(); // createdAt + i keeps the send order (CHAT_ATTACHMENT_ORDER)

  // One INSERT (+ its attachments in the same transaction) — the Postgres trigger fires NOTIFY on commit, so the
  // realtime hydration already sees the attachments. Channel updatedAt and member lastRead are updated lazily on
  // next read (getChannels / markAsRead) to keep the hot path at 1 write.
  let created;
  try {
    created = await db.chatMessage.create({
      data: {
        content: input.content,
        channelId: ch.id,
        authorId: session.user.id,
        parentId: input.parentId ?? null,
        ...(files.length > 0 && {
          attachments: {
            create: files.map((f, i) => ({ ...f, channelId: ch.id, uploaderId: session.user.id, createdAt: new Date(base + i) })),
          },
        }),
      },
      include: { attachments: { select: CHAT_ATTACHMENT_SELECT, orderBy: CHAT_ATTACHMENT_ORDER } },
    });
  } catch (err) {
    // fileKey is unique: the same upload sent twice at once.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ActionError("Tệp này đã được gửi trong một tin nhắn khác");
    }
    throw err;
  }
  // Thông báo đẩy về điện thoại (Ogs OS App) — chạy sau khi trả lời, thiếu cấu hình Firebase thì tự bỏ qua (lib/push/chat-push.ts).
  queueChatPush(created.id);
  return created;
}

export async function editMessage(id: string, content: string) {
  const session = await requireAuth();
  const messageId = assertId(id, "Mã tin nhắn");
  const text = parseInput(contentSchema, content);
  const msg = await db.chatMessage.findUnique({
    where: { id: messageId },
    select: { authorId: true, channelId: true, _count: { select: { attachments: true } } },
  });
  if (!msg) throw new ActionError("Message not found");
  // Text may only be emptied when the message still carries files.
  if (!text && msg._count.attachments === 0) throw new ActionError("Tin nhắn không được để trống");
  // Only the author can edit — and only while they can still access the channel (removed from a private one → no).
  if (msg.authorId !== session.user.id) throw new ActionError("Only the author can edit this message");
  await requireChannelAccess(msg.channelId, session);
  return db.chatMessage.update({ where: { id: messageId }, data: { content: text, editedAt: new Date() } });
}

export async function deleteMessage(id: string) {
  const session = await requireAuth();
  const messageId = assertId(id, "Mã tin nhắn");
  const msg = await db.chatMessage.findUnique({
    where: { id: messageId },
    select: { authorId: true, channelId: true },
  });
  if (!msg) throw new ActionError("Message not found");
  // Author (while they can still access the channel) or a moderator (chat.manage) can delete.
  if (!(await canModerate(session))) {
    if (msg.authorId !== session.user.id) throw new ActionError("Chỉ người gửi hoặc người quản lý Chat mới xoá được tin nhắn này");
    await requireChannelAccess(msg.channelId, session);
  }
  // The message and its thread replies cascade (rows); their R2 objects are deleted here, after the rows are gone.
  const files = await db.chatAttachment.findMany({
    where: { OR: [{ messageId }, { message: { parentId: messageId } }] },
    select: { fileKey: true },
  });
  await db.chatMessage.delete({ where: { id: messageId } });
  await deleteChatObjects(files.map((f) => f.fileKey));
}

// ========== REACTIONS ==========

export async function toggleReaction(messageId: string, emoji: string) {
  const session = await requireAuth();
  const userId = session.user.id;
  const id = assertId(messageId, "Mã tin nhắn");
  if (typeof emoji !== "string" || emoji.length === 0 || emoji.length > EMOJI_MAX_LENGTH) {
    throw new ActionError("Biểu tượng cảm xúc không hợp lệ");
  }
  const msg = await db.chatMessage.findUnique({
    where: { id },
    select: { channelId: true },
  });
  if (!msg) throw new ActionError("Message not found");
  await requireChannelAccess(msg.channelId, session);
  const existing = await db.chatReaction.findUnique({
    where: { messageId_userId_emoji: { messageId: id, userId, emoji } },
  });
  if (existing) {
    await db.chatReaction.delete({ where: { id: existing.id } });
    return { added: false };
  }
  await db.chatReaction.create({ data: { messageId: id, userId, emoji } });
  return { added: true };
}

/**
 * Mark the channel read up to now. Returns the server time written as lastRead (ms), or null when the
 * caller is not a member (non-members viewing a PUBLIC channel have no unread state). The sidebar uses
 * it to tell whether a later unread snapshot already reflects this read.
 */
export async function markAsRead(channelId: string): Promise<number | null> {
  const session = await requireAuth();
  const id = assertId(channelId, "Mã nhóm");
  const readAt = new Date();
  const { count } = await db.channelMember.updateMany({
    where: { channelId: id, userId: session.user.id },
    data: { lastRead: readAt },
  });
  return count > 0 ? readAt.getTime() : null;
}

/**
 * OGS-393 — ẩn hội thoại khỏi danh sách Chat của CHÍNH người gọi (vuốt trái / chuột phải → Xoá). Ai đọc được hội thoại đều ẩn được
 * (requireChannelAccess). Không xoá tin, không rời nhóm, người khác không đổi gì. Ẩn = đã đọc tới bây giờ (số chưa đọc không treo).
 * Kênh công khai / kênh dự án mà người gọi chưa là thành viên → ghi thêm thành viên (như khi mở kênh — getChannel) để giữ được mốc ẩn.
 * Có tin gốc mới hơn mốc ẩn → hội thoại hiện lại (lib/chat/chat-list-model isHiddenByUser). Trả giờ server đã ghi (ms) để thanh
 * bên cập nhật số chưa đọc (useNoteChannelRead).
 */
export async function hideConversation(channelId: string): Promise<{ hiddenAt: number }> {
  const session = await requireAuth();
  const ch = await requireChannelAccess(channelId, session);
  const at = new Date();
  await db.channelMember.upsert({
    where: { channelId_userId: { channelId: ch.id, userId: session.user.id } },
    update: { hiddenAt: at, lastRead: at },
    create: { channelId: ch.id, userId: session.user.id, hiddenAt: at, lastRead: at },
  });
  revalidatePath("/chat");
  return { hiddenAt: at.getTime() };
}

// ========== HEARTBEAT (presence) ==========

export async function heartbeat() {
  const session = await requireAuth();
  await db.user.update({ where: { id: session.user.id }, data: { lastSeen: new Date() } });
}

// ========== PEOPLE ==========

/**
 * Người thêm được vào kênh / nhắc tên trong chat: mọi tài khoản đang mở, CÓ bot agent (role SYSTEM — thêm vào nhóm để bot đọc tin
 * nhóm, vd Agent CSKH), không gồm tài khoản admin hệ thống (chatPeopleWhere). Picker việc / PIC nơi khác dùng getUsers (không bot).
 */
export async function getChatUsers() {
  const session = await requireAuth();
  // Tài khoản duyệt app: chỉ người cùng kênh (không thấy danh sách nhân viên).
  const where = (await isReviewUser(session.user.id))
    ? { locked: false, id: { in: await channelPeerIds(session.user.id) } }
    : { locked: false, ...chatPeopleWhere() };
  return db.user.findMany({
    where,
    select: { id: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
  });
}

// ========== ONLINE USERS ==========

export async function getOnlineUsers() {
  const session = await requireAuth();
  // Tài khoản duyệt app (src/lib/review-accounts.ts): chỉ người cùng kênh — không thấy danh sách nhân viên.
  if (await isReviewUser(session.user.id)) {
    return withOnline(await db.user.findMany({
      where: { locked: false, id: { in: await channelPeerIds(session.user.id) } },
      select: ONLINE_USER_SELECT,
      orderBy: { name: "asc" },
    }));
  }
  // Danh sách người nhắn tin (sidebar) — không gồm tài khoản admin hệ thống (DM cũ vẫn còn ở danh sách kênh); CÓ bot trợ lý (role
  // SYSTEM) để mọi người nhắn được cho bot.
  return cached("users:online", 10, async () => withOnline(await db.user.findMany({
    where: { locked: false, ...chatPeopleWhere() },
    select: ONLINE_USER_SELECT,
    orderBy: { name: "asc" },
  })));
}

// OGS-232: kèm họ tên hồ sơ Nhân sự (profileName) để ô tìm ở Chat ra cả khi tên tài khoản khác tên hồ sơ (wizard Nhân sự gắn hồ sơ
// vào tài khoản có sẵn mà không đổi tên tài khoản).
const ONLINE_USER_SELECT = {
  id: true,
  name: true,
  role: true,
  lastSeen: true,
  avatarUrl: true,
  employee: { select: { fullName: true } },
} as const;

function withOnline<T extends { lastSeen: Date | null; employee: { fullName: string } | null }>(
  users: T[],
): (Omit<T, "employee"> & { online: boolean; profileName: string | null })[] {
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  return users.map(({ employee, ...u }) => ({
    ...u,
    online: u.lastSeen ? u.lastSeen > fiveMinAgo : false,
    profileName: employee?.fullName ?? null,
  }));
}

// ========== UNREAD COUNT ==========

/**
 * Unread top-level messages per channel the user is a member of (thread replies don't count — same rule as
 * the live badge deltas). Not cached: the sidebar merges live deltas on top, so the snapshot must be exact as
 * of `UNREAD_AS_OF_KEY` — the server time (ms) the counts were read, stored under that reserved key. Read the
 * counts through useChatUnreadCounts (it strips the key); never sum the raw values.
 */
export async function getUnreadCounts(): Promise<Record<string, number>> {
  const session = await requireAuth();
  const userId = session.user.id;
  const asOf = Date.now();
  const rows = await db.$queryRaw<{ channelId: string; count: number }[]>`
    SELECT m."channelId" AS "channelId", COUNT(*)::int AS "count"
      FROM channel_member cm
      JOIN chat_message m ON m."channelId" = cm."channelId"
     WHERE cm."userId" = ${userId}
       AND m."createdAt" > cm."lastRead"
       AND m."authorId" <> ${userId}
       AND m."parentId" IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM chat_channel c
           JOIN channel_member o ON o."channelId" = c.id AND o."userId" <> ${userId}
           JOIN "user" u ON u.id = o."userId"
          WHERE c.id = cm."channelId" AND c.type = 'DM' AND u.locked)
     GROUP BY m."channelId"`;

  // OGS-146: kênh dự án của space loại người xem bị chặn đã ẩn khỏi danh sách → không đếm chưa đọc.
  const hidden = new Set(await blockedProjectChannelIds(session.user.blockedSpaceTypes));
  const counts: Record<string, number> = { [UNREAD_AS_OF_KEY]: asOf };
  for (const r of rows) {
    if (r.count > 0 && !hidden.has(r.channelId)) counts[r.channelId] = r.count;
  }
  return counts;
}
