import { formatKrNumber, krBarPercent, krMetricView } from "@/lib/kr-metric";
import { cn } from "@/lib/utils";

// Chỉ số KR (chỉ hiển thị): "120 / 200 · 60%" + thanh mảnh (dừng ở 100%). Không có gì → không render.
// Không state → dùng được ở cả server lẫn client (list, chi tiết goal, popup KR).

export interface KrProgressProps {
  current: number | null;
  target: number | null;
  /** Bề rộng thanh tiến độ (class Tailwind). */
  barClassName?: string;
  className?: string;
}

function describe(current: number | null, target: number | null): string {
  const cur = current == null ? "chưa có" : formatKrNumber(current);
  return target == null ? `Current ${cur}` : `Current ${cur} · Target ${formatKrNumber(target)}`;
}

export function KrProgress({ current, target, barClassName = "w-16", className }: KrProgressProps) {
  const view = krMetricView(current, target);
  if (!view) return null;
  const label = describe(current, target);
  return (
    <span
      data-testid="kr-progress"
      title={label}
      className={cn("inline-flex min-w-0 items-center gap-2 text-[11px] leading-4 text-slate-600", className)}
    >
      <span className="sr-only">Tiến độ KR: </span>
      <span className="truncate tabular-nums">{view.text}</span>
      {view.hasTarget ? (
        <span aria-hidden className={cn("h-1 shrink-0 overflow-hidden rounded-full bg-slate-200", barClassName)}>
          <span className="block h-full rounded-full bg-blue-500" style={{ width: `${krBarPercent(view.percent)}%` }} />
        </span>
      ) : null}
    </span>
  );
}
