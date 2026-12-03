"use client";

import { useCallback, useEffect, useState } from "react";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { applyTypingEvent, nextTypingExpiry, type TypingEntry } from "@/lib/chat-typing-model";
import type { RealtimeEvent } from "@/lib/realtime-events";

// "<tên> đang soạn…" cuối khung chat: bot (vd Trợ lý) báo đang làm gì trong lúc người nhắn chờ trả lời (src/lib/chat-typing-model.ts).
// Tắt khi bot báo off, khi tin của người đó tới, hoặc tự hết hạn.

/** Ai đang soạn trong kênh `channelId` (theo realtime stream chung). */
export function useChannelTyping(channelId: string, currentUserId: string): TypingEntry[] {
  const [entries, setEntries] = useState<TypingEntry[]>([]);

  useEffect(() => setEntries([]), [channelId]);

  const onEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type === "chat_typing" && event.channelId === channelId) {
        setEntries((prev) => applyTypingEvent(prev, event, Date.now()));
      } else if (event.type === "new_message" && event.channelId === channelId && !event.parentId) {
        setEntries((prev) => prev.filter((e) => e.userId !== event.author.id));
      }
    },
    [channelId],
  );
  useRealtimeEvents(onEvent, currentUserId);

  // Hết hạn: hẹn đúng lúc người sớm nhất hết hạn.
  useEffect(() => {
    const next = nextTypingExpiry(entries);
    if (next === null) return;
    const timer = setTimeout(() => setEntries((prev) => prev.filter((e) => e.expiresAt > Date.now())), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [entries]);

  return entries;
}

export function TypingIndicator({ entries }: { entries: readonly TypingEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <div data-typing-indicator aria-live="polite" className="flex flex-col gap-1 px-5 pb-2 pt-1">
      {entries.map((e) => (
        <div key={e.userId} className="flex items-center gap-2 text-[12px] text-slate-500">
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-slate-100 px-2.5" aria-hidden>
            {[0, 150, 300].map((delay) => (
              <span
                key={delay}
                className="h-1.5 w-1.5 rounded-full bg-slate-400 motion-safe:animate-bounce"
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </span>
          <span>
            <span className="font-medium text-slate-700">{e.name}</span> {e.label}…
          </span>
        </div>
      ))}
    </div>
  );
}
