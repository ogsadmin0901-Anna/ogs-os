import { cn } from "@/lib/utils";
import { GOAL_UPDATE_MAX_CHARS } from "@/lib/goal-status";

// Bộ đếm "n/280" + vòng tiến độ nhỏ (kiểu Atlassian) cho ô viết update.

export const UPDATE_MAX_CHARS = GOAL_UPDATE_MAX_CHARS;
/** Từ ngưỡng này bộ đếm chuyển màu hổ phách (sắp hết chỗ). */
export const UPDATE_WARN_CHARS = UPDATE_MAX_CHARS - 20;

const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function counterTone(count: number): { text: string; stroke: string } {
  if (count >= UPDATE_MAX_CHARS) return { text: "text-red-600", stroke: "stroke-red-600" };
  if (count >= UPDATE_WARN_CHARS) return { text: "text-amber-700", stroke: "stroke-amber-500" };
  return { text: "text-slate-500", stroke: "stroke-blue-600" };
}

export function CharCounter({ count, id, className }: { count: number; id?: string; className?: string }) {
  const tone = counterTone(count);
  const ratio = Math.min(count / UPDATE_MAX_CHARS, 1);
  return (
    <span id={id} className={cn("inline-flex items-center gap-1.5 text-[12px] tabular-nums", tone.text, className)}>
      <svg width="16" height="16" viewBox="0 0 16 16" className="-rotate-90" aria-hidden>
        <circle cx="8" cy="8" r={RING_RADIUS} fill="none" strokeWidth="2" className="stroke-slate-200" />
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - ratio)}
          className={cn(tone.stroke, count === 0 && "opacity-0")}
        />
      </svg>
      <span>
        {count}/{UPDATE_MAX_CHARS}
        <span className="sr-only"> ký tự</span>
      </span>
    </span>
  );
}
