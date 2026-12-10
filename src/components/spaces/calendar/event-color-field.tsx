"use client";

import { useRef, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { DEFAULT_EVENT_COLOR, type CalendarEventColor } from "@/lib/calendar-event-colors";
import { EVENT_COLOR_CHOICES } from "./calendar-colors";
import { useTranslations } from "next-intl";

// Ô chọn màu của khối lịch (như Google Calendar): 12 chấm màu, chọn 1. Xanh dương = màu mặc định (lưu null).
// Radio group đúng chuẩn bàn phím: Tab vào ô đang chọn, ← → ↑ ↓ / Home / End đổi màu.

interface EventColorFieldProps {
  labelId: string;
  value: CalendarEventColor | null;
  onChange: (color: CalendarEventColor | null) => void;
}

export function EventColorField({ labelId, value, onChange }: EventColorFieldProps) {
  const tlCalendarEventColor = useTranslations("common.calendarEventColor");
  const t = useTranslations("components.spaces.calendar.eventColorField");
  const current = value ?? DEFAULT_EVENT_COLOR;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const pick = (key: CalendarEventColor) => onChange(key === DEFAULT_EVENT_COLOR ? null : key);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = EVENT_COLOR_CHOICES.findIndex((choice) => choice.key === current);
    const last = EVENT_COLOR_CHOICES.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    pick(EVENT_COLOR_CHOICES[next].key);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-labelledby={labelId} onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-1.5">
      {EVENT_COLOR_CHOICES.map((choice, index) => {
        const selected = choice.key === current;
        const label = tlCalendarEventColor(choice.key) + (choice.key === DEFAULT_EVENT_COLOR ? t("macDinh") : "");
        return (
          <button
            key={choice.key}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            tabIndex={selected ? 0 : -1}
            onClick={() => pick(choice.key)}
            className={`flex h-6 w-6 items-center justify-center rounded-full text-white transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 ${choice.color.dot} ${
              selected ? "ring-2 ring-slate-900/70 ring-offset-2" : ""
            }`}
          >
            {selected && <Check size={13} strokeWidth={3} aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}
