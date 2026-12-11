"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAppLocale } from "@/components/i18n/use-format";
import type { Ymd } from "@/lib/calendar-time";
import { formatWeekHeading, formatWeekHeadingShort, type DayRange } from "@/lib/calendar-month";
import type { CalendarSprint } from "./calendar-sprints";
import { CalendarPopover } from "./calendar-popover";
import { MiniMonth } from "./mini-month";
import { useTranslations } from "next-intl";

// Tiêu đề tuần trên thanh công cụ = nút mở lịch tháng nhỏ (như Google Calendar bản hẹp): "Tháng 10, 2026 ▾".
// Popup: tuần đang xem tô xanh, khoảng sprint tô tím, ngày có khối = chấm; bấm ngày → nhảy tới tuần đó + đóng.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

interface CalendarMonthPickerProps {
  date: Ymd;
  today: Ymd;
  week: DayRange;
  sprint: CalendarSprint | null;
  busyDays: ReadonlySet<Ymd>;
  onPick: (day: Ymd) => void;
}

export function CalendarMonthPicker({ date, today, week, sprint, busyDays, onPick }: CalendarMonthPickerProps) {
  const t = useTranslations("components.spaces.calendar.calendarMonthPicker");
  const locale = useAppLocale();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <h2 aria-live="polite" className="min-w-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("chonTuanTrenLichThang")}
        className={`inline-flex h-9 min-w-0 max-w-full items-center gap-1 rounded-md pl-2 pr-1.5 text-[20px] font-medium tracking-tight text-slate-900 transition-colors hover:bg-slate-100 active:bg-slate-200 @max-md:text-[18px] @max-xs:pl-1 @max-xs:pr-0.5 ${open ? "bg-slate-100" : ""} ${FOCUS_RING}`}
      >
        <span className="truncate @max-md:hidden">{formatWeekHeading(date, locale)}</span>
        <span className="truncate @md:hidden">{formatWeekHeadingShort(date, locale)}</span>
        <ChevronDown size={18} aria-hidden className={`shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <CalendarPopover anchorRef={buttonRef} label={t("chonTuan")} initialFocus="button[data-day][tabindex='0']" onClose={close} className="w-[264px] p-3">
          <MiniMonth
            date={date}
            today={today}
            highlight={week}
            sprint={sprint}
            busyDays={busyDays}
            onPick={(day) => {
              close();
              onPick(day);
            }}
          />
        </CalendarPopover>
      )}
    </h2>
  );
}
