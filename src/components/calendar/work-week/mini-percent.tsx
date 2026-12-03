"use client";

import { useEffect, useRef, useState } from "react";
import { clampPercent } from "./work-week-format";

// % gọn cho 1 dòng checklist (subtask): thanh trượt nhỏ + số. Kéo xong (thả tay / dừng 600ms) mới lưu. Chỉ xem → thanh
// mảnh + số. Subtask đã Xong luôn 100%.

const COMMIT_DELAY_MS = 600;

interface MiniPercentProps {
  value: number;
  label: string;
  editable: boolean;
  onCommit: (percent: number) => void;
  /** Độ rộng (mặc định w-28 / w-32). */
  className?: string;
}

export function MiniPercent({ value, label, editable, onCommit, className }: MiniPercentProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = draft ?? value;

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const commit = (next: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setDraft(null);
    const v = clampPercent(next);
    if (v !== value) onCommit(v);
  };

  if (!editable) {
    return (
      <span className={`flex shrink-0 items-center gap-1.5 ${className ?? "w-28"}`} aria-label={`${label}: ${shown}%`}>
        <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
          <span className="block h-full rounded-full bg-blue-500" style={{ width: `${shown}%` }} />
        </span>
        <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-slate-600">{shown}%</span>
      </span>
    );
  }
  return (
    <span className={`flex shrink-0 items-center gap-1.5 ${className ?? "w-32"}`} data-mini-percent>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={shown}
        onChange={(e) => {
          const next = Number(e.target.value);
          setDraft(next);
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => commit(next), COMMIT_DELAY_MS);
        }}
        onPointerUp={() => draft !== null && commit(draft)}
        onClick={(e) => e.stopPropagation()}
        aria-label={label}
        aria-valuetext={`${shown}%`}
        className="h-4 min-w-0 flex-1 cursor-pointer accent-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
      />
      <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-slate-700">{shown}%</span>
    </span>
  );
}
