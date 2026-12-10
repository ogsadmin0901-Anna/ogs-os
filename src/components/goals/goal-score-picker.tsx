"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type KeyboardEvent } from "react";
import type { GoalStatus } from "@prisma/client";
import { GOAL_SCORE_MAX, GOAL_STATUS_META, formatGoalScore, statusForScore } from "@/lib/goal-status";
import { cn } from "@/lib/utils";

// 10 chấm chấm điểm 0.1–1.0 kiểu Atlassian Goals. radiogroup: ←/→ (↑/↓), Home/End, Space.
// Chấm tô màu theo trạng thái đang chọn; rê chuột (mouse) xem trước màu theo bảng điểm (0–3 / 4–6 / 7–10).

const SCORES = Array.from({ length: GOAL_SCORE_MAX }, (_, i) => i + 1);

export interface GoalScorePickerProps {
  status: GoalStatus;
  score: number | null;
  onChange: (score: number) => void;
  disabled?: boolean;
  /** id của nhãn hiển thị (VD "Trạng thái"). */
  labelledBy?: string;
}

/** Phím → điểm mới (theo mẫu radio WAI-ARIA, không quay vòng). null = phím không dùng. */
function scoreForKey(key: string, current: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return Math.min(GOAL_SCORE_MAX, current + 1);
    case "ArrowLeft":
    case "ArrowUp":
      return Math.max(1, current - 1);
    case "Home":
      return 1;
    case "End":
      return GOAL_SCORE_MAX;
    default:
      return null;
  }
}

export function GoalScorePicker({ status, score, onChange, disabled = false, labelledBy }: GoalScorePickerProps) {
  const tStatus = useTranslations("common.goalStatus");
  const [hover, setHover] = useState<number | null>(null);
  const dotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = score != null && score >= 1 ? score : null;
  const preview = disabled ? null : hover;
  const filledUpTo = preview ?? score ?? 0;
  const fill = GOAL_STATUS_META[preview != null ? statusForScore(preview) : status].dot;

  function choose(value: number) {
    onChange(value);
    dotRefs.current[value - 1]?.focus();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const value = scoreForKey(e.key, selected ?? 0);
    if (value == null) return;
    e.preventDefault();
    choose(value);
  }

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      onKeyDown={handleKeyDown}
      onPointerLeave={() => setHover(null)}
      className="flex items-center"
    >
      {SCORES.map((value) => (
        <button
          key={value}
          ref={(el) => {
            dotRefs.current[value - 1] = el;
          }}
          type="button"
          role="radio"
          aria-checked={selected === value}
          aria-label={`${formatGoalScore(value)} – ${tStatus(`${statusForScore(value)}.label`)}`}
          tabIndex={value === (selected ?? 1) ? 0 : -1}
          disabled={disabled}
          onClick={() => choose(value)}
          onPointerEnter={(e) => {
            // Chỉ xem trước khi rê chuột — chạm (touch) không để lại màu xem trước.
            if (e.pointerType === "mouse") setHover(value);
          }}
          className="group flex h-8 w-5 items-center justify-center outline-none disabled:cursor-not-allowed"
        >
          <span
            aria-hidden
            className={cn(
              "h-3.5 w-3.5 rounded-full motion-safe:transition-transform motion-safe:duration-150",
              "group-focus-visible:ring-2 group-focus-visible:ring-blue-500 group-focus-visible:ring-offset-1",
              !disabled && "group-hover:scale-110",
              value <= filledUpTo ? fill : "bg-slate-200",
            )}
          />
        </button>
      ))}
    </div>
  );
}
