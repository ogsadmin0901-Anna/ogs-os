"use client";

import { useEffect, useRef, useState } from "react";
import { QUICK_PERCENTS, clampPercent } from "./work-week-format";
import { useTranslations } from "next-intl";

// Cập nhật % hoàn thành tay (việc KHÔNG có checklist): thanh kéo (bàn phím ← → / PageUp / Home…) + ô số + nút nhanh
// 0/25/50/75/100. Kéo → lưu sau khi dừng tay; ô số → lưu khi Enter / rời ô; nút nhanh → lưu ngay.

const COMMIT_DELAY_MS = 600;

interface WeekProgressControlProps {
  value: number;
  label: string;
  onCommit: (percent: number) => void;
}

export function WeekProgressControl({ value, label, onCommit }: WeekProgressControlProps) {
  const t = useTranslations("components.calendar.workWeek.weekProgressControl");
  const [draft, setDraft] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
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

  const onSlide = (next: number) => {
    setDraft(next);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => commit(next), COMMIT_DELAY_MS);
  };

  const commitText = () => {
    if (text === null) return;
    const parsed = Number(text.replace(",", ".").replace("%", "").trim());
    setText(null);
    if (text.trim() !== "" && Number.isFinite(parsed)) commit(parsed);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5" data-progress-control>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={shown}
        onChange={(e) => onSlide(Number(e.target.value))}
        onPointerUp={() => draft !== null && commit(draft)}
        aria-label={label}
        aria-valuetext={`${shown}%`}
        className="h-5 min-w-[8rem] flex-1 cursor-pointer accent-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
      />
      <label className="inline-flex items-center gap-1 text-[12px] text-slate-500">
        <span className="sr-only">{t("so", { label })}</span>
        <input
          type="text"
          inputMode="numeric"
          value={text ?? String(shown)}
          onFocus={(e) => {
            setText(String(shown));
            e.currentTarget.select();
          }}
          onChange={(e) => setText(e.target.value)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitText();
            } else if (e.key === "Escape") setText(null);
          }}
          data-progress-input
          className="h-7 w-12 rounded-md border border-slate-300 bg-white px-1.5 text-right text-[13px] tabular-nums text-slate-800 outline-none hover:border-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
        />
        %
      </label>
      <div role="group" aria-label={t("chonNhanh")} className="flex gap-1">
        {QUICK_PERCENTS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => commit(p)}
            aria-pressed={shown === p}
            className={`h-7 min-w-[2.25rem] rounded-md border px-1.5 text-[12px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
              shown === p ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
