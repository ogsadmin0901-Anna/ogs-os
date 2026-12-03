"use client";

import { useMemo } from "react";
import type { Message } from "@/components/chat/chat-message-merge";

export const QUICK_EMOJIS = ["👍", "❤️", "😂", "🎉", "🔥", "🙏", "👀", "✅"];

export function ReactionBar({
  message,
  currentUserId,
  onToggle,
}: {
  message: Message;
  currentUserId: string;
  onToggle: (emoji: string) => void;
}) {
  const grouped = useMemo(() => {
    const map = new Map<string, { count: number; mine: boolean; names: string[] }>();
    for (const r of message.reactions ?? []) {
      const g = map.get(r.emoji) ?? { count: 0, mine: false, names: [] };
      g.count++;
      if (r.userId === currentUserId) g.mine = true;
      if (r.user?.name) g.names.push(r.user.name);
      map.set(r.emoji, g);
    }
    return [...map.entries()];
  }, [message.reactions, currentUserId]);

  if (grouped.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {grouped.map(([emoji, g]) => (
        <button
          key={emoji}
          onClick={() => onToggle(emoji)}
          title={g.names.length > 0 ? g.names.join(", ") : undefined}
          className={`flex items-center gap-1 rounded-full border px-1.5 py-px text-[11px] transition-colors ${
            g.mine
              ? "border-blue-300 bg-blue-50 text-blue-700"
              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300"
          }`}
        >
          <span>{emoji}</span>
          <span className="font-semibold">{g.count}</span>
        </button>
      ))}
    </div>
  );
}
