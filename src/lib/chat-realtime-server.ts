/**
 * Maps raw pg-notify chat events (src/lib/chat-pubsub.ts) to the per-user wire
 * events of the realtime stream (src/lib/realtime-events.ts).
 *
 * Visibility = the user is a member of the channel OR the channel is PUBLIC
 * (getChannels/requireChannelAccess let anyone read and post in PUBLIC
 * channels, so non-members viewing one must get live updates too).
 * Project channels (OGS-37) are never public: people who can view the project
 * become members when they open the channel (getChannel), so they get live
 * updates through membership like everyone else.
 *
 * Own events ARE delivered: the user's other devices need them, and the client
 * reconciles its optimistic copies (dedupe by id / pending-send matching).
 *
 * Hydration (`new_message` / `edit_message` need content from the DB) is
 * memoised per NOTIFY: pub-sub hands the SAME event object to every subscriber,
 * so N open streams cost 1 query instead of N. A failed load is retried once and
 * never memoised (a transient DB error must not drop the event for every stream;
 * the SSE route sends a `resync` when it still fails).
 */

import { db } from "@/lib/db";
import { getPublicChannels, getUserChannels, type ChatEvent } from "@/lib/chat-pubsub";
import type { EditMessageEvent, NewMessageEvent, RealtimeEvent } from "@/lib/realtime-events";
import { CHAT_ATTACHMENT_ORDER, CHAT_ATTACHMENT_SELECT } from "@/lib/chat-attachments";
import { channelChangedAudience } from "@/lib/chat-channel-rename-model";
import { isReviewUser } from "@/lib/review-accounts-server";
import { parseTaskStatusEvent } from "@/lib/task-sync/task-status-sync-model";

/** Files ride along with new/edit events (same shape as the actions return; no R2 key / URL). */
const attachmentsSelect = { select: CHAT_ATTACHMENT_SELECT, orderBy: CHAT_ATTACHMENT_ORDER } as const;

type NewMessageBody = Omit<NewMessageEvent, "isMember">;

/** Cap on thread participants carried by a thread-reply event. */
const THREAD_USERS_MAX = 100;

const loadMemberChannels = async (userId: string): Promise<string[]> => {
  const rows = await db.channelMember.findMany({ where: { userId }, select: { channelId: true } });
  return rows.map((r) => r.channelId);
};

const loadPublicChannels = async (): Promise<string[]> => {
  // Kênh dự án (có projectId) luôn coi là Riêng tư (OGS-37) — dữ liệu cũ còn PUBLIC cũng không phát cho cả công ty.
  const rows = await db.chatChannel.findMany({ where: { type: "PUBLIC", projectId: null }, select: { id: true } });
  return rows.map((r) => r.id);
};

export async function channelAccess(userId: string, channelId: string): Promise<{ visible: boolean; isMember: boolean }> {
  const member = await getUserChannels(userId, loadMemberChannels);
  if (member.has(channelId)) return { visible: true, isMember: true };
  // Tài khoản duyệt app (src/lib/review-accounts.ts): không nhận tin của kênh công khai mình chưa tham gia.
  if (await isReviewUser(userId)) return { visible: false, isMember: false };
  const publics = await getPublicChannels(loadPublicChannels);
  return { visible: publics.has(channelId), isMember: false };
}

/** Warm both caches for a freshly connected stream. */
export async function primeChannelAccess(userId: string): Promise<void> {
  await Promise.all([getUserChannels(userId, loadMemberChannels), getPublicChannels(loadPublicChannels)]);
}

const hydrated = new WeakMap<ChatEvent, Promise<NewMessageBody | EditMessageEvent | null>>();

function memo(event: ChatEvent, load: () => Promise<NewMessageBody | EditMessageEvent | null>) {
  let promise = hydrated.get(event);
  if (!promise) {
    promise = load()
      .catch(() => load())
      .catch((err: unknown) => {
        hydrated.delete(event);
        throw err;
      });
    hydrated.set(event, promise);
  }
  return promise;
}

function hydrateNewMessage(event: Extract<ChatEvent, { type: "new_message" }>) {
  return memo(event, async () => {
    const msg = await db.chatMessage.findUnique({
      where: { id: event.messageId },
      select: {
        id: true,
        content: true,
        createdAt: true,
        channelId: true,
        parentId: true,
        author: { select: { id: true, name: true, avatarUrl: true } },
        channel: { select: { name: true, type: true } },
        attachments: attachmentsSelect,
        // Thread reply → who is in the thread (desktop popups for "a thread I'm in"); same query, memoised per NOTIFY.
        parent: {
          select: {
            authorId: true,
            replies: { select: { authorId: true }, distinct: ["authorId"], take: THREAD_USERS_MAX },
          },
        },
      },
    });
    if (!msg) return null;
    const threadUserIds = msg.parent
      ? [...new Set([msg.parent.authorId, ...msg.parent.replies.map((r) => r.authorId)])]
      : undefined;
    return {
      type: "new_message",
      channelId: msg.channelId,
      channelName: msg.channel.name,
      channelType: msg.channel.type,
      messageId: msg.id,
      parentId: msg.parentId,
      content: msg.content,
      author: msg.author,
      createdAt: msg.createdAt.toISOString(),
      attachments: msg.attachments,
      ...(threadUserIds ? { threadUserIds } : {}),
    } satisfies NewMessageBody;
  });
}

function hydrateEdit(event: Extract<ChatEvent, { type: "edit_message" }>) {
  return memo(event, async () => {
    const msg = await db.chatMessage.findUnique({
      where: { id: event.messageId },
      select: { id: true, content: true, editedAt: true, pinnedAt: true, channelId: true, attachments: attachmentsSelect },
    });
    if (!msg) return null;
    return {
      type: "edit_message",
      channelId: msg.channelId,
      messageId: msg.id,
      content: msg.content,
      editedAt: msg.editedAt ? msg.editedAt.toISOString() : null,
      attachments: msg.attachments,
      pinnedAt: msg.pinnedAt ? msg.pinnedAt.toISOString() : null,
    } satisfies EditMessageEvent;
  });
}

/** The wire event this user should receive for a raw chat event, or null. */
export async function chatEventToWire(userId: string, event: ChatEvent): Promise<RealtimeEvent | null> {
  // OGS-314: chỉ mã việc — luồng SSE lọc space bị chặn trước (src/app/api/chat/sse/route.ts); máy nhận tải lại theo quyền mình.
  if (event.type === "work_item_status") return parseTaskStatusEvent(event);
  if (event.type === "membership_changed") {
    // Only the affected user's channel list changes (cache already invalidated by pub-sub).
    return event.userId === userId ? { type: "channels_changed" } : null;
  }
  if (event.type === "channel_changed") {
    // Kênh bị xoá (EXC-1562): báo MỌI người, kể cả nhóm riêng tư — lúc này không còn tra được ai là thành viên (dòng
    // channel_member đã bị xoá cascade, cache thành viên có thể đã bị xoá theo). Sự kiện chỉ mang mã kênh đã xoá;
    // client làm mới danh sách và đưa người đang mở kênh đó về /chat.
    if (event.op === "DELETE") return { type: "channel_deleted", channelId: event.channelId };
    // Private channels/DMs: created reach their members through membership_changed; an UPDATE (rename, EXC-1560)
    // has no membership change, so only the channel's members get it (lib/chat-channel-rename-model).
    const audience = channelChangedAudience(event);
    if (audience === "everyone") return { type: "channels_changed" };
    if (audience === "none") return null;
    return (await channelAccess(userId, event.channelId)).isMember ? { type: "channels_changed" } : null;
  }

  const access = await channelAccess(userId, event.channelId);
  if (!access.visible) return null;

  switch (event.type) {
    case "new_message": {
      const body = (await hydrateNewMessage(event)) as NewMessageBody | null;
      return body ? { ...body, isMember: access.isMember } : null;
    }
    case "edit_message":
      return (await hydrateEdit(event)) as EditMessageEvent | null;
    case "delete_message":
      return { type: "delete_message", channelId: event.channelId, messageId: event.messageId };
    case "typing":
      // Người báo không cần thấy chỉ báo của chính mình.
      return event.userId === userId
        ? null
        : { type: "chat_typing", channelId: event.channelId, userId: event.userId, name: event.name, label: event.label, ttlMs: event.ttlMs };
    case "reaction":
      return {
        type: "reaction",
        channelId: event.channelId,
        messageId: event.messageId,
        emoji: event.emoji,
        userId: event.userId,
        added: event.added,
      };
  }
}
