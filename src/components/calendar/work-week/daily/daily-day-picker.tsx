"use client";

import { useId, type KeyboardEvent } from "react";
import { dayOfWeek, VN_WEEKDAY_LONG, VN_WEEKDAY_SHORT, weekDays, type Ymd } from "@/lib/calendar-time";

// Chọn ngày báo cáo trong tuần đang xem (T2 → CN). Ngày sau hôm nay bị khoá. Mũi tên trái / phải đổi ngày.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export function DailyDayPicker({
  weekStart,
  today,
  value,
  onChange,
}: {
  weekStart: Ymd;
  today: Ymd;
  value: Ymd;
  onChange: (day: Ymd) => void;
}) {
  const idPrefix = useId();
  const days = weekDays(weekStart);
  const selectable = days.filter((d) => d <= today);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const idx = selectable.indexOf(value);
    const next = selectable[idx + (e.key === "ArrowLeft" ? -1 : 1)];
    if (!next) return;
    e.preventDefault();
    onChange(next);
    document.getElementById(`${idPrefix}-${next}`)?.focus();
  };

  return (
    <div role="group" aria-label="Chọn ngày báo cáo" className="grid grid-cols-7 gap-1" onKeyDown={onKeyDown}>
      {days.map((d) => {
        const active = d === value;
        const future = d > today;
        const isToday = d === today;
        return (
          <button
            key={d}
            id={`${idPrefix}-${d}`}
            type="button"
            disabled={future}
            aria-pressed={active}
            aria-label={`${VN_WEEKDAY_LONG[dayOfWeek(d)]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}${isToday ? " (hôm nay)" : ""}`}
            title={future ? "Chưa tới ngày này" : undefined}
            onClick={() => onChange(d)}
            className={`flex flex-col items-center rounded-md py-1 leading-tight transition-colors ${FOCUS_RING} ${
              active
                ? "bg-blue-600 text-white shadow-sm"
                : future
                  ? "cursor-not-allowed text-slate-400"
                  : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <span className={`text-[11px] font-medium ${active ? "text-blue-100" : future ? "" : "text-slate-500"}`}>
              {VN_WEEKDAY_SHORT[dayOfWeek(d)]}
            </span>
            <span className={`text-[13px] font-semibold tabular-nums ${isToday && !active ? "text-blue-600" : ""}`}>
              {Number(d.slice(8))}
            </span>
          </button>
        );
      })}
    </div>
  );
}
