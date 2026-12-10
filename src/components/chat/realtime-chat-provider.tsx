"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getUnreadCounts } from "@/actions/chat";
import { RealtimeUserContext, useRealtimeEvents } from "@/hooks/use-realtime-events";
import { UNREAD_AS_OF_KEY, type RealtimeEvent } from "@/lib/realtime-events";
import { toast } from "sonner";
import { wasChannelDeletedHere } from "@/components/chat/deleted-channels";
import { useTranslations } from "next-intl";

/**
 * RealtimeChatProvider — turns the shared realtime stream (one EventSource per
 * browser, src/lib/realtime-client.ts) into live sidebar unread badges.
 *
 * Badge = newest server snapshot + live messages NEWER than that snapshot.
 *   - A snapshot (`getUnreadCounts`, from the layout render or fetched here on
 *     the first stream open) carries `asOf`, the server time it was read. Live
 *     deltas are kept per message with their server `createdAt`, so a snapshot
 *     only absorbs the messages it already counts — whatever order snapshots and
 *     events arrive in, and whether or not a delta was flushed yet. Nothing is
 *     counted twice and nothing newer is dropped.
 *   - Reads: the open channel always shows 0. A channel read in this tab
 *     (<ChatMessages/> reports the server `readAt` of its markAsRead) ignores
 *     snapshots older than that read and live messages up to it.
 *   - A message in the open channel only counts as read while the tab is
 *     visible; in a background tab it stays unread until the tab is looked at.
 *   - `channels_changed` (joined/added/new DM/public channel) and `resync`
 *     (events may have been missed) trigger a debounced router.refresh() so the
 *     sidebar's channel list + snapshot are fetched again; the first stream open
 *     (`resync.initial`) only refetches the counts.
 *   - `channel_deleted` (EXC-1562): refresh the list; the tab showing that channel goes back to /chat with a
 *     "Nhóm đã bị xoá" toast (no toast for the user who deleted it from this tab).
 *   - `session_ended` (account locked/deleted) signs this browser out.
 */

interface UnreadSnapshot {
  counts: Record<string, number>;
  /** Server time (ms) the counts were read; -Infinity when unknown (empty fallback snapshot). */
  asOf: number;
}

interface LiveDelta {
  channelId: string;
  /** Server createdAt (ms). */
  createdAt: number;
}

interface UnreadState {
  /** Snapshot fetched by the provider itself (initial resync); layout snapshots arrive as props. */
  fetched: UnreadSnapshot | null;
  /** Live unread messages, by messageId. */
  deltas: Record<string, LiveDelta>;
  /** Channels read in this tab: server time of the read, or null while the read is still in flight. */
  readAt: Record<string, number | null>;
}

interface RealtimeChatContextValue {
  state: UnreadState;
  activeChannelId: string | null;
  adoptSnapshot: (snapshot: UnreadSnapshot) => void;
  noteChannelRead: (channelId: string, readAt: number | null) => void;
}

const RealtimeChatContext = createContext<RealtimeChatContextValue | null>(null);

const REFRESH_DEBOUNCE_MS = 400;
/** Coalesce bursts of messages into one state update (a timer, not rAF: rAF never runs in hidden tabs). */
const FLUSH_DELAY_MS = 50;
const FORCE_LOGOUT_PATH = "/api/force-logout";
const EMPTY_STATE: UnreadState = { fetched: null, deltas: {}, readAt: {} };

function activeChannelIdFromPath(pathname: string): string | null {
  // Matches /chat/<id> (and nested), not the /chat index.
  const match = pathname.match(/^\/chat\/([^/]+)/);
  return match ? match[1] : null;
}

const isTabVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

function parseSnapshot(raw: Record<string, number> | null | undefined): UnreadSnapshot {
  const counts: Record<string, number> = {};
  let asOf = Number.NEGATIVE_INFINITY;
  for (const [key, value] of Object.entries(raw ?? {})) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    if (key === UNREAD_AS_OF_KEY) asOf = value;
    else if (value > 0) counts[key] = value;
  }
  return { counts, asOf };
}

const newest = (a: UnreadSnapshot, b: UnreadSnapshot | null) => (b && b.asOf > a.asOf ? b : a);

function filterDeltas(deltas: Record<string, LiveDelta>, keep: (d: LiveDelta) => boolean): Record<string, LiveDelta> {
  const entries = Object.entries(deltas);
  const kept = entries.filter(([, d]) => keep(d));
  return kept.length === entries.length ? deltas : Object.fromEntries(kept);
}

/** Drop what a snapshot read at `asOf` already accounts for. Returns `prev` when nothing changes. */
function pruneBySnapshot(prev: UnreadState, asOf: number): UnreadState {
  const deltas = filterDeltas(prev.deltas, (d) => d.createdAt > asOf);
  const readEntries = Object.entries(prev.readAt);
  const keptReads = readEntries.filter(([, at]) => at === null || at > asOf);
  const readAt = keptReads.length === readEntries.length ? prev.readAt : Object.fromEntries(keptReads);
  const fetched = prev.fetched && prev.fetched.asOf <= asOf ? null : prev.fetched;
  if (deltas === prev.deltas && readAt === prev.readAt && fetched === prev.fetched) return prev;
  return { fetched, deltas, readAt };
}

function mergeUnread(snapshot: UnreadSnapshot, state: UnreadState, activeChannelId: string | null): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const [channelId, count] of Object.entries(snapshot.counts)) {
    if (channelId === activeChannelId) continue;
    const readAt = state.readAt[channelId];
    // Read in this tab after the snapshot was taken (or the read is still in flight) → its count is stale.
    if (readAt !== undefined && (readAt === null || readAt > snapshot.asOf)) continue;
    merged[channelId] = count;
  }
  for (const delta of Object.values(state.deltas)) {
    if (delta.channelId === activeChannelId) continue;
    if (delta.createdAt <= snapshot.asOf) continue; // already counted by the snapshot
    const readAt = state.readAt[delta.channelId];
    if (typeof readAt === "number" && delta.createdAt <= readAt) continue; // read since
    merged[delta.channelId] = (merged[delta.channelId] ?? 0) + 1;
  }
  return merged;
}

export function RealtimeChatProvider({ currentUserId, children }: { currentUserId: string; children: React.ReactNode }) {
  const t = useTranslations("components.chat.realtimeChatProvider");
  const router = useRouter();
  const pathname = usePathname();
  const activeChannelId = activeChannelIdFromPath(pathname);
  const [state, setState] = useState<UnreadState>(EMPTY_STATE);

  /** The channel's earlier live messages are read now; `markPending` = a markAsRead is on its way. */
  const clearChannel = useCallback((channelId: string, markPending: boolean) => {
    setState((prev) => {
      const deltas = filterDeltas(prev.deltas, (d) => d.channelId !== channelId);
      const readAt = markPending && prev.readAt[channelId] !== null ? { ...prev.readAt, [channelId]: null } : prev.readAt;
      return deltas === prev.deltas && readAt === prev.readAt ? prev : { ...prev, deltas, readAt };
    });
  }, []);

  const activeChannelRef = useRef<string | null>(activeChannelId);
  useEffect(() => {
    activeChannelRef.current = activeChannelId;
    // A channel opened in a background tab is not read until the tab is looked at.
    if (activeChannelId && isTabVisible()) clearChannel(activeChannelId, true);
  }, [activeChannelId, clearChannel]);

  useEffect(() => {
    const onVisibility = () => {
      const channelId = activeChannelRef.current;
      if (channelId && isTabVisible()) clearChannel(channelId, false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [clearChannel]);

  const pendingRef = useRef<Map<string, LiveDelta>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPending = useCallback(() => {
    flushTimerRef.current = null;
    const entries = [...pendingRef.current];
    pendingRef.current = new Map();
    if (entries.length === 0) return;
    setState((prev) => {
      const fresh = entries.filter(([messageId]) => !prev.deltas[messageId]);
      return fresh.length === 0 ? prev : { ...prev, deltas: { ...prev.deltas, ...Object.fromEntries(fresh) } };
    });
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      router.refresh();
    }, REFRESH_DEBOUNCE_MS);
  }, [router]);

  /** Messages between the server render and the first stream open are in no snapshot yet → refetch the counts. */
  const refreshSnapshot = useCallback(async () => {
    try {
      const snapshot = parseSnapshot(await getUnreadCounts());
      setState((prev) => {
        if (prev.fetched && prev.fetched.asOf >= snapshot.asOf) return prev;
        const pruned = pruneBySnapshot(prev, snapshot.asOf);
        return { ...pruned, fetched: snapshot };
      });
    } catch (err) {
      console.error("[chat] unread counts refresh failed:", err);
    }
  }, []);

  const onEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type === "session_ended") {
        window.location.assign(FORCE_LOGOUT_PATH);
        return;
      }
      if (event.type === "channels_changed") return scheduleRefresh();
      if (event.type === "channel_deleted") {
        // Đang mở nhóm vừa bị xoá → về /chat (không để trang làm mới vào kênh không còn → màn lỗi).
        if (event.channelId === activeChannelRef.current) {
          if (!wasChannelDeletedHere(event.channelId)) toast.info(t("nhomDaBiXoa"));
          activeChannelRef.current = null;
          router.replace("/chat");
        }
        return scheduleRefresh();
      }
      if (event.type === "resync") {
        if (event.initial) void refreshSnapshot();
        else scheduleRefresh();
        return;
      }
      if (event.type !== "new_message") return;
      if (event.parentId) return; // thread replies don't change the channel badge
      if (!event.isMember) return; // unread is only tracked for memberships
      if (event.author.id === currentUserId) return;
      if (event.channelId === activeChannelRef.current && isTabVisible()) return; // being read live
      const createdAt = Date.parse(event.createdAt);
      pendingRef.current.set(event.messageId, {
        channelId: event.channelId,
        createdAt: Number.isNaN(createdAt) ? Date.now() : createdAt,
      });
      if (flushTimerRef.current === null) flushTimerRef.current = setTimeout(flushPending, FLUSH_DELAY_MS);
    },
    [scheduleRefresh, currentUserId, flushPending, t, router, refreshSnapshot],
  );
  useRealtimeEvents(onEvent, currentUserId);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, []);

  const adoptSnapshot = useCallback((snapshot: UnreadSnapshot) => {
    setState((prev) => pruneBySnapshot(prev, snapshot.asOf));
  }, []);

  const noteChannelRead = useCallback((channelId: string, readAt: number | null) => {
    setState((prev) => {
      const current = prev.readAt[channelId];
      if (readAt === null) {
        // Nothing was recorded (not a member / request failed): stop treating the channel as "read pending".
        if (current !== null) return prev;
        const rest = { ...prev.readAt };
        delete rest[channelId];
        return { ...prev, readAt: rest };
      }
      if (typeof current === "number" && current >= readAt) return prev;
      return {
        ...prev,
        readAt: { ...prev.readAt, [channelId]: readAt },
        deltas: filterDeltas(prev.deltas, (d) => d.channelId !== channelId || d.createdAt > readAt),
      };
    });
  }, []);

  const value = useMemo(
    () => ({ state, activeChannelId, adoptSnapshot, noteChannelRead }),
    [state, activeChannelId, adoptSnapshot, noteChannelRead],
  );
  return (
    <RealtimeUserContext.Provider value={currentUserId}>
      <RealtimeChatContext.Provider value={value}>{children}</RealtimeChatContext.Provider>
    </RealtimeUserContext.Provider>
  );
}

/**
 * Live per-channel unread counts: the server snapshot (`getUnreadCounts`, with
 * its reserved asOf key) merged with realtime deltas. Outside the provider it
 * degrades to the snapshot alone.
 */
export function useChatUnreadCounts(serverCounts: Record<string, number>): Record<string, number> {
  const ctx = useContext(RealtimeChatContext);
  const serverSnapshot = useMemo(() => parseSnapshot(serverCounts), [serverCounts]);
  const adoptSnapshot = ctx?.adoptSnapshot;
  useEffect(() => {
    adoptSnapshot?.(serverSnapshot);
  }, [adoptSnapshot, serverSnapshot]);

  const state = ctx?.state;
  const activeChannelId = ctx?.activeChannelId ?? null;
  return useMemo(() => {
    if (!state) return serverSnapshot.counts;
    return mergeUnread(newest(serverSnapshot, state.fetched), state, activeChannelId);
  }, [state, serverSnapshot, activeChannelId]);
}

/** Report a markAsRead result (server `readAt` ms, or null when nothing was recorded) to the sidebar badges. */
export function useNoteChannelRead(): (channelId: string, readAt: number | null) => void {
  const ctx = useContext(RealtimeChatContext);
  return ctx?.noteChannelRead ?? noop;
}

function noop(): void {}
