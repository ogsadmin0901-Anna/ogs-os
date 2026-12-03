"use client";

import { useEffect } from "react";
import { heartbeat } from "@/actions/chat";

/**
 * Mount once per dashboard session. Pings `lastSeen` on mount, focus,
 * visibility change, and every 60s while visible. Drives online status.
 */
export function PresenceHeartbeat() {
  useEffect(() => {
    let cancelled = false;
    const ping = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      heartbeat().catch(() => {});
    };

    ping(); // initial

    const interval = setInterval(ping, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") ping();
    };
    window.addEventListener("focus", ping);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", ping);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return null;
}
