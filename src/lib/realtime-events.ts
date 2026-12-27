/**
 * Wire format of the single realtime stream — shared by the SSE route (server)
 * and the browser realtime client (src/lib/realtime-client.ts).
 *
 * One stream per BROWSER carries both chat and notification events:
 *   server  ──SSE──▶  leader tab  ──BroadcastChannel──▶  other tabs
 *
 * The path stays `/api/chat/sse` on purpose: the production nginx config only
 * disables buffering + allows long reads for `^/api/(chat|notifications)/sse`.
 */

import type { ChatAttachmentView } from "@/lib/chat-attachments";
import type { TypingEvent } from "@/lib/chat-typing-model";
import type { TaskStatusEvent } from "@/lib/task-sync/task-status-sync-model";

export const REALTIME_SSE_PATH = "/api/chat/sse";
/**
 * BroadcastChannel name used to fan events out to the other tabs of the browser.
 * Scoped per user: after an account switch in the same browser, tabs of the new
 * user must never follow (or feed) a stream opened for the previous one.
 */
export const realtimeBusName = (userId: string): string => `arena-realtime:${userId}`;
/** Web Locks name — whoever holds it is the tab that owns the user's EventSource. Scoped per user. */
export const realtimeLockName = (userId: string): string => `arena-realtime-leader:${userId}`;
/** Server heartbeat cadence (named SSE event `ping`). Must stay well under proxy read timeouts. */
export const REALTIME_PING_MS = 25_000;
/** Reconnect delay the server suggests to the browser's native EventSource retry. */
export const REALTIME_RETRY_MS = 3_000;
/** How often an open stream re-checks that its user still exists and is not locked. */
export const REALTIME_SESSION_CHECK_MS = 30_000;

/**
 * Reserved key in the unread-count snapshot (`getUnreadCounts`): server time (ms)
 * at which the counts were read. Live deltas for messages created after it are
 * added on top; older ones are already part of the snapshot. Never a channel id.
 */
export const UNREAD_AS_OF_KEY = "__asOf";

export interface RealtimeAuthor {
  id: string;
  name: string | null;
  avatarUrl?: string | null;
}

export interface NewMessageEvent {
  type: "new_message";
  channelId: string;
  channelName: string | null;
  channelType: string;
  messageId: string;
  parentId: string | null;
  content: string;
  author: RealtimeAuthor;
  createdAt: string;
  /** Files of the message, in send order (optional: events from a server built before attachments). */
  attachments?: ChatAttachmentView[];
  /** Thread replies only: who started / replied in the thread (desktop-notify "thread I'm in"). */
  threadUserIds?: string[];
  /** Whether the receiving user is a member (only members accumulate unread badges). */
  isMember: boolean;
}

/** A new bell notification of the receiving user — hydrated server-side (own row only) for the desktop popup. */
export interface NotificationNewEvent {
  type: "notification_new";
  notificationId: string;
  notificationType?: string;
  title?: string;
  /** Truncated server-side (NOTIFICATION_MESSAGE_MAX). */
  message?: string;
  link?: string | null;
}

/** Longest notification message carried on the realtime stream (popups show ~120 chars). */
export const NOTIFICATION_MESSAGE_MAX = 300;

export interface EditMessageEvent {
  type: "edit_message";
  channelId: string;
  messageId: string;
  content: string;
  editedAt: string | null;
  /** The message's current files (a bot's demo message can swap its video — lib/agent/demo.ts). */
  attachments?: ChatAttachmentView[];
  /** Ghim ở thanh đầu kênh (OGS-225): ISO lúc ghim, null = không ghim. Ghim / bỏ ghim cũng bắn edit_message (UPDATE chat_message). */
  pinnedAt?: string | null;
}

export interface DeleteMessageEvent {
  type: "delete_message";
  channelId: string;
  messageId: string;
}

export interface ReactionEvent {
  type: "reaction";
  channelId: string;
  messageId: string;
  emoji: string;
  userId: string;
  added: boolean;
}

export type { TypingEvent, TaskStatusEvent };

export type RealtimeEvent =
  | NewMessageEvent
  /** "<tên> đang soạn…" trong 1 kênh (bot báo trong lúc người chờ) — src/lib/chat-typing-model.ts. */
  | TypingEvent
  | EditMessageEvent
  | DeleteMessageEvent
  | ReactionEvent
  /** The user's channel list changed (joined/left/added, public channel created/removed). */
  | { type: "channels_changed" }
  /** Kênh bị xoá (gửi cho mọi người dùng): làm mới danh sách; đang mở kênh đó → về /chat. */
  | { type: "channel_deleted"; channelId: string }
  | { type: "notification_count"; count: number }
  | NotificationNewEvent
  /**
   * OGS-314: 1 việc / việc con đổi trạng thái (trigger DB — prisma/sql/2026-12-27-ogs314-task-status-notify.sql). Chỉ mang mã; màn đang hiện
   * việc đó tự tải lại theo quyền người xem (src/hooks/use-task-status-sync.ts).
   */
  | TaskStatusEvent
  /** Được mời vào cuộc họp riêng tư — hộp lời mời góc trên bên phải tự tải (src/components/meet-transcript/meeting-invite-popup.tsx). */
  | { type: "meeting_invite"; recordingId: string }
  /** First event of every stream: the user the server authenticated it for. */
  | { type: "session"; userId: string }
  /** The user was locked or deleted — the stream closes and must not reconnect. */
  | { type: "session_ended" }
  /**
   * Events may have been missed — consumers should refetch what they show.
   * `initial` = first connection of a fresh browser session (only views that
   * rendered before the stream opened need to catch up; no full refresh).
   */
  | { type: "resync"; initial?: boolean };

export type RealtimeEventType = RealtimeEvent["type"];

const EVENT_TYPES: ReadonlySet<string> = new Set<RealtimeEventType>([
  "new_message",
  "edit_message",
  "delete_message",
  "reaction",
  "chat_typing",
  "channels_changed",
  "channel_deleted",
  "notification_count",
  "notification_new",
  "meeting_invite",
  "work_item_status",
  "session",
  "session_ended",
  "resync",
]);

/** Narrow untrusted JSON (SSE payload or BroadcastChannel message) to a known event. */
export function parseRealtimeEvent(raw: unknown): RealtimeEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const type = (raw as { type?: unknown }).type;
  if (typeof type !== "string" || !EVENT_TYPES.has(type)) return null;
  return raw as RealtimeEvent;
}
