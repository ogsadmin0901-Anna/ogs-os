"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useChatUnreadCounts } from "@/components/chat/realtime-chat-provider";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import type { RealtimeEvent } from "@/lib/realtime-events";
import { badgedTitle } from "@/lib/desktop-notify-rules";

/**
 * Prefix the browser tab title with "(N) " — N = unread chat messages (live
 * sidebar counts) + unread bell notifications. Next.js rewrites <title> on
 * navigation, so a MutationObserver re-applies the prefix whenever the title
 * changes. Renders nothing.
 */
export function TabTitleBadge({ serverUnreadCounts }: { serverUnreadCounts: Record<string, number> }) {
  const chatCounts = useChatUnreadCounts(serverUnreadCounts);
  const chatTotal = useMemo(() => Object.values(chatCounts).reduce((sum, n) => sum + n, 0), [chatCounts]);
  const [notificationCount, setNotificationCount] = useState(0);
  const onEvent = useCallback((event: RealtimeEvent) => {
    if (event.type === "notification_count") setNotificationCount(event.count);
  }, []);
  useRealtimeEvents(onEvent);

  const total = chatTotal + notificationCount;
  useEffect(() => {
    const apply = () => {
      const next = badgedTitle(document.title, total);
      if (document.title !== next) document.title = next;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = badgedTitle(document.title, 0);
    };
  }, [total]);

  return null;
}
