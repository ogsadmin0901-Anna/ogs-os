"use client";

import { useCallback, useEffect, useRef } from "react";
import { markAsRead } from "@/actions/chat";
import { useNoteChannelRead } from "@/components/chat/realtime-chat-provider";

/** Live messages are marked read at most once per this window. */
const MARK_READ_DEBOUNCE_MS = 3000;

const isTabVisible = () => document.visibilityState === "visible";

/**
 * Mark-as-read for the open channel; returns the debounced marker for live messages from others.
 *
 * Only what the user could see counts as read: a channel open in a BACKGROUND tab owes its read until the
 * tab is looked at. The server readAt goes to the sidebar badges (useNoteChannelRead).
 */
export function useMarkChannelRead(channelId: string): () => void {
  const noteChannelRead = useNoteChannelRead();
  const markReadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readOwedRef = useRef(false);

  const markReadNow = useCallback(() => {
    readOwedRef.current = false;
    markAsRead(channelId)
      .then((readAt) => noteChannelRead(channelId, readAt))
      .catch((err) => {
        console.error("[chat] mark as read failed:", err);
        noteChannelRead(channelId, null);
      });
  }, [channelId, noteChannelRead]);

  // Debounced for live messages — coalesces rapid SSE events into at most one write / 3s.
  const markReadDebounced = useCallback(() => {
    if (!isTabVisible()) {
      readOwedRef.current = true;
      return;
    }
    if (markReadTimer.current) return;
    markReadTimer.current = setTimeout(() => {
      markReadTimer.current = null;
      if (isTabVisible()) markReadNow();
      else readOwedRef.current = true;
    }, MARK_READ_DEBOUNCE_MS);
  }, [markReadNow]);

  // Open → read now (or once visible). Leaving the channel / page or hiding the tab flushes a pending debounced
  // read: those messages were seen live, dropping the timer would leave them unread.
  useEffect(() => {
    if (isTabVisible()) markReadNow();
    else readOwedRef.current = true;

    const flush = () => {
      if (!markReadTimer.current) return;
      clearTimeout(markReadTimer.current);
      markReadTimer.current = null;
      markReadNow();
    };
    const onVisibility = () => {
      if (!isTabVisible()) return flush();
      if (readOwedRef.current) markReadNow();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      flush();
      readOwedRef.current = false;
    };
  }, [markReadNow]);

  return markReadDebounced;
}
