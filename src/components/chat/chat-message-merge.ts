/**
 * Pure helpers that reconcile the chat message list with realtime events,
 * catch-up fetches and optimistic sends. All return new arrays (never mutate).
 *
 * Ordering invariant: real messages sorted by createdAt, optimistic temps
 * (not yet confirmed by the server) kept at the end in send order — a temp's
 * client-side timestamp must not be compared with server clocks.
 */

import type { NewMessageEvent, ReactionEvent } from "@/lib/realtime-events";
import { carryPreviews, type ChatAttachmentView } from "@/lib/chat-attachments";

export interface ReactionLite {
  emoji: string;
  userId: string;
  user?: { name: string | null };
}

export interface Message {
  id: string;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
  channelId: string;
  authorId: string;
  parentId: string | null;
  author: { id: string; name: string | null; role: string; avatarUrl?: string | null };
  reactions?: ReactionLite[];
  /** Files in send order (optimistic copies carry local previewUrl). */
  attachments?: ChatAttachmentView[];
  /** Lúc ghim ở thanh đầu kênh (OGS-225); null / không có = không ghim. */
  pinnedAt?: Date | string | null;
  _count: { replies: number };
}

/** What the server confirmed for an optimistic send. */
export interface ConfirmedSend {
  id: string;
  createdAt: Date;
  attachments?: ChatAttachmentView[];
}

/** Optimistic ids: "temp-…" (channel) / "tmp-…" (thread reply). */
export function isTempId(id: string): boolean {
  return id.startsWith("temp-") || id.startsWith("tmp-");
}

const time = (d: Date | string) => new Date(d).getTime();

export function sortMessages(list: Message[]): Message[] {
  const real = list.filter((m) => !isTempId(m.id)).sort((a, b) => time(a.createdAt) - time(b.createdAt));
  return [...real, ...list.filter((m) => isTempId(m.id))];
}

export function wireToMessage(ev: NewMessageEvent): Message {
  return {
    id: ev.messageId,
    content: ev.content,
    createdAt: new Date(ev.createdAt),
    editedAt: null,
    channelId: ev.channelId,
    authorId: ev.author.id,
    parentId: ev.parentId,
    author: { id: ev.author.id, name: ev.author.name, role: "", avatarUrl: ev.author.avatarUrl ?? null },
    reactions: [],
    attachments: ev.attachments ?? [],
    _count: { replies: 0 },
  };
}

/** Insert a confirmed message at its chronological position (no-op if present). */
export function insertMessage(prev: Message[], msg: Message): Message[] {
  if (prev.some((m) => m.id === msg.id)) return prev;
  return sortMessages([...prev, msg]);
}

/**
 * The server confirmed an optimistic message (send resolved, or its realtime
 * echo / a catch-up row arrived first). Drops the temp if the real row is
 * already listed, else swaps the temp's id/timestamp; `insertIfMissing`
 * re-adds it when a snapshot reset dropped the temp in the meantime.
 */
export function confirmTemp(
  prev: Message[],
  tempId: string,
  real: ConfirmedSend,
  insertIfMissing: Message | null,
): Message[] {
  if (prev.some((m) => m.id === real.id)) {
    return prev.some((m) => m.id === tempId) ? prev.filter((m) => m.id !== tempId) : prev;
  }
  // Server ids for the files (download links), keeping the local previews already on screen.
  const confirm = (m: Message): Message => ({
    ...m,
    id: real.id,
    createdAt: real.createdAt,
    attachments: real.attachments ? carryPreviews(real.attachments, m.attachments) : m.attachments,
  });
  if (prev.some((m) => m.id === tempId)) {
    return sortMessages(prev.map((m) => (m.id === tempId ? confirm(m) : m)));
  }
  return insertIfMissing ? insertMessage(prev, confirm(insertIfMissing)) : prev;
}

export interface MergeWindowOptions {
  /**
   * Rows changed by a live event AFTER the server read `fresh` (inserted, edited, reacted to): the local copy
   * is newer — never drop or replace it with the stale server row.
   */
  protect?: (id: string) => boolean;
  /** Rows deleted live: a server window read before the delete must not bring them back. */
  deleted?: ReadonlySet<string>;
}

/**
 * Merge a server window into the list: rows in `fresh` replace/extend local
 * ones; confirmed local rows at/after `coveredFrom` that the server no longer
 * returns were deleted while we weren't listening. `coveredFrom = null` → no
 * deletion inference (window boundary unknown). See MergeWindowOptions for
 * live changes that are newer than the window.
 */
export function mergeWindow(
  prev: Message[],
  fresh: Message[],
  coveredFrom: Date | null,
  opts: MergeWindowOptions = {},
): Message[] {
  const protect = opts.protect ?? (() => false);
  const deleted = opts.deleted;
  const freshRows = deleted && deleted.size > 0 ? fresh.filter((m) => !deleted.has(m.id)) : fresh;
  const freshById = new Map(freshRows.map((m) => [m.id, m]));
  const from = coveredFrom ? time(coveredFrom) : null;
  const kept = prev.filter(
    (m) => isTempId(m.id) || freshById.has(m.id) || protect(m.id) || from === null || time(m.createdAt) < from,
  );
  const keptIds = new Set(kept.map((m) => m.id));
  const merged = kept.map((m) => (protect(m.id) ? m : freshById.get(m.id) ?? m));
  return sortMessages([...merged, ...freshRows.filter((m) => !keptIds.has(m.id))]);
}

/** Apply a reaction event idempotently (`added` is the resulting state). */
export function applyReaction(m: Message, ev: ReactionEvent): Message {
  if (m.id !== ev.messageId) return m;
  const existing = m.reactions ?? [];
  const has = existing.some((r) => r.userId === ev.userId && r.emoji === ev.emoji);
  if (ev.added === has) return m;
  return {
    ...m,
    reactions: ev.added
      ? [...existing, { emoji: ev.emoji, userId: ev.userId }]
      : existing.filter((r) => !(r.userId === ev.userId && r.emoji === ev.emoji)),
  };
}
