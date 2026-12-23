"use client";

import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { getMessagesSince, getThreadMessages } from "@/actions/chat";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import type { NewMessageEvent, RealtimeEvent } from "@/lib/realtime-events";
import { chatMessageSignature } from "@/lib/chat-attachments";
import {
  applyReaction,
  confirmTemp,
  insertMessage,
  isTempId,
  mergeWindow,
  sortMessages,
  wireToMessage,
  type ConfirmedSend,
  type Message,
} from "@/components/chat/chat-message-merge";

/** How many of the newest confirmed messages a catch-up re-validates (edits/deletes/reactions). */
const CATCH_UP_WINDOW = 30;
/**
 * A server snapshot (router.refresh → new initialMessages) was read some time before it arrives; rows changed
 * live within this window keep their live state.
 */
const SNAPSHOT_PROTECT_MS = 15_000;
/** Bound on remembered live changes / live deletes. */
const LIVE_MEMORY_MAX = 500;

interface Args {
  channelId: string;
  currentUserId: string;
  initialMessages: Message[];
  messages: Message[];
  setMessages: Dispatch<SetStateAction<Message[]>>;
  setThreadMessages: Dispatch<SetStateAction<Message[]>>;
  setThreadParent: Dispatch<SetStateAction<Message | null>>;
  threadParentId: string | null;
  /** A message from someone else landed in this channel (→ debounced mark-as-read). */
  onIncoming: () => void;
}

export interface ChannelRealtime {
  /** Call right before sendMessage for an optimistic message. */
  beginSend(temp: Message): void;
  /** sendMessage resolved — swap the temp for the real row (or drop it if the echo won). */
  confirmSend(temp: Message, real: ConfirmedSend): void;
  failSend(tempId: string): void;
}

/**
 * Live sync for one open channel on the shared realtime stream: applies
 * new/edit/delete/reaction events, reconciles optimistic sends with their
 * server echo (own messages are echoed so other devices stay in sync), and
 * catches up (refetch since the last known message) on mount and on every
 * `resync` — i.e. after any reconnect or leader hand-over.
 */
export function useChannelRealtime(args: Args): ChannelRealtime {
  const { channelId, currentUserId, initialMessages, setMessages, setThreadMessages, setThreadParent, onIncoming } = args;

  // Latest values for async callbacks without re-subscribing.
  const messagesRef = useRef(args.messages);
  const threadParentRef = useRef(args.threadParentId);
  const onIncomingRef = useRef(onIncoming);
  useEffect(() => {
    messagesRef.current = args.messages;
    threadParentRef.current = args.threadParentId;
    onIncomingRef.current = onIncoming;
  });

  /** Message ids already applied — dedupes replays, echoes and catch-up rows. */
  const appliedRef = useRef<Set<string>>(new Set(initialMessages.map((m) => m.id)));
  /** Optimistic sends awaiting the server: tempId → temp message. */
  const pendingRef = useRef<Map<string, Message>>(new Map());
  /** id → Date.now() of the last live change applied to that row (new / edit / reaction / own send / reply). */
  const liveTouchRef = useRef<Map<string, number>>(new Map());
  /** Ids deleted live — a server window read before the delete must not resurrect them. */
  const deletedRef = useRef<Set<string>>(new Set());

  const touch = useCallback((id: string) => {
    const touched = liveTouchRef.current;
    touched.delete(id); // re-insert → Map order = recency
    touched.set(id, Date.now());
    if (touched.size > LIVE_MEMORY_MAX) touched.delete(touched.keys().next().value as string);
  }, []);
  const markDeleted = useCallback((id: string) => {
    const deleted = deletedRef.current;
    deleted.add(id);
    if (deleted.size > LIVE_MEMORY_MAX) deleted.delete(deleted.values().next().value as string);
  }, []);
  /** Protect rows changed live at/after `since` (the moment the server window was requested). */
  const changedSince = useCallback((since: number) => (id: string) => (liveTouchRef.current.get(id) ?? 0) >= since, []);

  /** The in-flight optimistic send this server row confirms (same text, thread and files), if any. */
  const takePending = useCallback((row: Parameters<typeof chatMessageSignature>[0]): string | null => {
    const signature = chatMessageSignature(row);
    for (const [tempId, temp] of pendingRef.current) {
      if (chatMessageSignature(temp) === signature) {
        pendingRef.current.delete(tempId);
        return tempId;
      }
    }
    return null;
  }, []);

  // New server snapshot (navigation / router.refresh): same channel → merge so
  // live rows that arrived during the refetch survive; other channel → replace.
  const snapshotChannelRef = useRef(channelId);
  useEffect(() => {
    for (const m of initialMessages) appliedRef.current.add(m.id);
    if (snapshotChannelRef.current !== channelId) {
      snapshotChannelRef.current = channelId;
      pendingRef.current.clear();
      setMessages(sortMessages(initialMessages));
      return;
    }
    setMessages((prev) =>
      mergeWindow(prev, initialMessages, null, {
        protect: changedSince(Date.now() - SNAPSHOT_PROTECT_MS),
        deleted: deletedRef.current,
      }),
    );
  }, [changedSince, channelId, initialMessages, setMessages]);

  const onNewMessage = useCallback(
    (ev: NewMessageEvent) => {
      if (appliedRef.current.has(ev.messageId)) return;
      appliedRef.current.add(ev.messageId);
      touch(ev.messageId);
      const msg = wireToMessage(ev);
      const own = ev.author.id === currentUserId;
      // Echo of a send from THIS tab that is still in flight → confirm the temp.
      const tempId = own ? takePending(msg) : null;
      const real: ConfirmedSend = { id: msg.id, createdAt: msg.createdAt, attachments: msg.attachments };

      if (ev.parentId) {
        if (tempId) return setThreadMessages((prev) => confirmTemp(prev, tempId, real, null));
        touch(ev.parentId); // live reply count
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.parentId ? { ...m, _count: { replies: m._count.replies + 1 } } : m)),
        );
        if (threadParentRef.current === ev.parentId) setThreadMessages((prev) => insertMessage(prev, msg));
        return;
      }
      if (tempId) return setMessages((prev) => confirmTemp(prev, tempId, real, null));
      setMessages((prev) => insertMessage(prev, msg));
      if (!own) onIncomingRef.current();
    },
    [currentUserId, setMessages, setThreadMessages, takePending, touch],
  );

  const syncRef = useRef({ running: false, again: false });

  const runCatchUp = useCallback(async () => {
    // Channel filter: right after a channel switch the ref can still hold the old list.
    const confirmed = messagesRef.current.filter((m) => !isTempId(m.id) && m.channelId === channelId);
    const windowStart = confirmed.length
      ? new Date(confirmed[Math.max(0, confirmed.length - CATCH_UP_WINDOW)].createdAt)
      : null;
    const requestedAt = Date.now();
    const { messages: fresh, truncated } = await getMessagesSince(channelId, windowStart?.toISOString() ?? null);
    if (snapshotChannelRef.current !== channelId) return; // switched channel meanwhile

    const matchedTemps = new Set<string>();
    let incoming = false;
    for (const m of fresh as Message[]) {
      if (appliedRef.current.has(m.id)) continue;
      appliedRef.current.add(m.id);
      if (m.authorId !== currentUserId) incoming = true;
      else {
        const tempId = takePending(m);
        if (tempId) matchedTemps.add(tempId);
      }
    }
    // Truncated → only the newest rows came back; deletions are only inferable from there on.
    const coveredFrom = truncated ? (fresh[0] ? new Date(fresh[0].createdAt) : null) : windowStart;
    // Live changes that landed after the request went out are newer than `fresh` → keep them.
    setMessages((prev) =>
      mergeWindow(prev.filter((m) => !matchedTemps.has(m.id)), fresh as Message[], coveredFrom, {
        protect: changedSince(requestedAt),
        deleted: deletedRef.current,
      }),
    );
    if (incoming) onIncomingRef.current();

    const parentId = threadParentRef.current;
    if (!parentId) return;
    const thread = await getThreadMessages(parentId);
    if (threadParentRef.current !== parentId) return;
    const replies = thread.replies as unknown as Message[];
    for (const r of replies) {
      if (r.authorId === currentUserId && !appliedRef.current.has(r.id)) takePending(r);
      appliedRef.current.add(r.id);
    }
    setThreadParent(thread.parent as unknown as Message | null);
    setThreadMessages((prev) =>
      sortMessages([...replies, ...prev.filter((m) => isTempId(m.id) && pendingRef.current.has(m.id))]),
    );
  }, [changedSince, channelId, currentUserId, setMessages, setThreadMessages, setThreadParent, takePending]);

  const catchUp = useCallback(async () => {
    const sync = syncRef.current;
    if (sync.running) {
      sync.again = true;
      return;
    }
    sync.running = true;
    try {
      do {
        sync.again = false;
        await runCatchUp();
      } while (sync.again);
    } catch (err) {
      console.error("[chat] catch-up failed:", err);
    } finally {
      sync.running = false;
    }
  }, [runCatchUp]);

  // Covers the gap between the server render and this view subscribing.
  useEffect(() => {
    void catchUp();
  }, [catchUp]);

  const onEvent = useCallback(
    (ev: RealtimeEvent) => {
      if (ev.type === "resync") return void catchUp();
      if (!("channelId" in ev) || ev.channelId !== channelId) return;
      switch (ev.type) {
        case "new_message":
          return onNewMessage(ev);
        case "edit_message": {
          touch(ev.messageId);
          // Ghim / bỏ ghim (OGS-225) cũng tới đây với editedAt = null → giữ "đã sửa" như cũ, không tự gắn cờ sửa.
          const editedAt = ev.editedAt ? new Date(ev.editedAt) : null;
          // Server sends the message's current files: a bot's demo message can swap its video for a newer one (lib/agent/demo.ts).
          const edit = (m: Message): Message =>
            m.id === ev.messageId
              ? {
                  ...m,
                  content: ev.content,
                  editedAt: editedAt ?? m.editedAt,
                  attachments: ev.attachments ?? m.attachments,
                  ...(ev.pinnedAt !== undefined ? { pinnedAt: ev.pinnedAt ? new Date(ev.pinnedAt) : null } : {}),
                }
              : m;
          setMessages((prev) => prev.map(edit));
          setThreadMessages((prev) => prev.map(edit));
          setThreadParent((p) => (p ? edit(p) : p));
          return;
        }
        case "delete_message":
          markDeleted(ev.messageId);
          setMessages((prev) => prev.filter((m) => m.id !== ev.messageId));
          setThreadMessages((prev) => prev.filter((m) => m.id !== ev.messageId));
          return;
        case "reaction":
          touch(ev.messageId);
          setMessages((prev) => prev.map((m) => applyReaction(m, ev)));
          setThreadMessages((prev) => prev.map((m) => applyReaction(m, ev)));
          setThreadParent((p) => (p ? applyReaction(p, ev) : p));
          return;
      }
    },
    [catchUp, channelId, markDeleted, onNewMessage, setMessages, setThreadMessages, setThreadParent, touch],
  );
  useRealtimeEvents(onEvent, currentUserId);

  return {
    beginSend: (temp) => {
      pendingRef.current.set(temp.id, temp);
    },
    confirmSend: (temp, real) => {
      pendingRef.current.delete(temp.id);
      appliedRef.current.add(real.id);
      touch(real.id);
      const setter = temp.parentId ? setThreadMessages : setMessages;
      setter((prev) => confirmTemp(prev, temp.id, real, temp.parentId ? null : temp));
    },
    failSend: (tempId) => {
      pendingRef.current.delete(tempId);
    },
  };
}
