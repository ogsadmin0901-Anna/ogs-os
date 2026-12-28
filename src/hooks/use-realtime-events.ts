"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { subscribeRealtime } from "@/lib/realtime-client";
import type { RealtimeEvent } from "@/lib/realtime-events";

/**
 * The signed-in user the realtime stream belongs to. Provided by
 * RealtimeChatProvider (dashboard layout); the stream, its leader lock and its
 * cross-tab bus are all scoped to this id.
 */
export const RealtimeUserContext = createContext<string | null>(null);

/**
 * Listen to the browser-wide realtime stream (chat + notifications + work item
 * status changes — OGS-314, consume those through useTaskStatusSync). Every
 * component shares the same connection — never open an EventSource directly.
 * The handler may change between renders without re-subscribing.
 *
 * `userId` defaults to RealtimeUserContext; without a user nothing is
 * subscribed (no stream may be shared across accounts).
 */
export function useRealtimeEvents(handler: (event: RealtimeEvent) => void, userId?: string | null): void {
  const contextUserId = useContext(RealtimeUserContext);
  const streamUserId = userId ?? contextUserId;
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!streamUserId) return;
    return subscribeRealtime(streamUserId, (event) => handlerRef.current(event));
  }, [streamUserId]);
}
