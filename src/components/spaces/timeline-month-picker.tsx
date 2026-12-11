"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { CalendarPopover } from "@/components/spaces/calendar/calendar-popover";
import { monthKey, monthParts, shiftMonth, type MonthKey } from "@/lib/timeline-month";
import { useMonthTitle } from "@/components/spaces/use-timeline-month";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Nút tiêu đề tháng trên thanh điều hướng Timeline ("Tháng 10/2026 ▾") → popup chọn tháng: ‹ năm › + lưới 12 tháng.
// Tháng đang xem = nền xanh đậm, tháng hiện tại = viền xanh, tháng có kế hoạch (thanh epic / việc đi qua) = chấm nhỏ.
// Popup dùng chung CalendarPopover của tab Lịch (portal ra body, Esc / bấm ra ngoài để đóng, giữ Tab bên trong).
// Bàn phím: 1 điểm Tab (roving tabindex) — mũi tên ±1 / ±3 tháng, Home / End = tháng 1 / 12, PageUp / PageDown = ±1 năm.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
const YEAR_BTN = cn(
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900",
  FOCUS_RING,
);
const COLUMNS = 3;
const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS, PageUp: -12, PageDown: 12 };

interface TimelineMonthPickerProps {
  month: MonthKey;
  currentMonth: MonthKey;
  /** Tháng có ít nhất 1 thanh epic / việc đi qua. */
  busyMonths: ReadonlySet<MonthKey>;
  onPick: (month: MonthKey) => void;
}

export function TimelineMonthPicker({ month, currentMonth, busyMonths, onPick }: TimelineMonthPickerProps) {
  const t = useTranslations("components.spaces.timelineMonthPicker");
  const monthTitle = useMonthTitle();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("chonThang")}
        className={cn(
          "inline-flex h-8 min-w-0 items-center gap-1 rounded-md pl-2 pr-1.5 text-[15px] font-semibold tabular-nums text-slate-900 transition-colors hover:bg-slate-100 active:bg-slate-200",
          open && "bg-slate-100",
          FOCUS_RING,
        )}
      >
        <span className="truncate">{monthTitle(month)}</span>
        <ChevronDown size={16} aria-hidden className={cn("shrink-0 text-slate-500 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <CalendarPopover anchorRef={buttonRef} label={t("chonThang")} initialFocus="button[data-month][tabindex='0']" onClose={close} className="w-[256px] p-3">
          <MonthGrid
            month={month}
            currentMonth={currentMonth}
            busyMonths={busyMonths}
            onPick={(picked) => {
              close();
              onPick(picked);
            }}
          />
        </CalendarPopover>
      )}
    </>
  );
}

function monthClass(key: MonthKey, month: MonthKey, currentMonth: MonthKey): string {
  if (key === month) return "bg-blue-600 font-semibold text-white hover:bg-blue-700";
  if (key === currentMonth) return "font-semibold text-blue-700 ring-1 ring-inset ring-blue-300 hover:bg-blue-50";
  return "text-slate-700 hover:bg-slate-100";
}

function MonthGrid({ month, currentMonth, busyMonths, onPick }: TimelineMonthPickerProps) {
  const t = useTranslations("components.spaces.timelineMonthPicker");
  const monthTitle = useMonthTitle();
  const [focusKey, setFocusKey] = useState(month);
  const year = monthParts(focusKey).year;
  const gridRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(false);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-month="${focusKey}"]`)?.focus();
  }, [focusKey]);

  const moveFocus = (next: MonthKey, focus: boolean) => {
    pendingFocus.current = focus;
    setFocusKey(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const { month: m } = monthParts(focusKey);
    const delta = e.key === "Home" ? 1 - m : e.key === "End" ? 12 - m : KEY_STEPS[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    moveFocus(shiftMonth(focusKey, delta), true);
  };

  return (
    <section aria-label={t("chonThang")} className="select-none">
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => moveFocus(shiftMonth(focusKey, -12), false)} aria-label={t("namTruoc")} className={YEAR_BTN}>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <p aria-live="polite" className="flex-1 text-center text-[13px] font-semibold tabular-nums text-slate-800">
          {t("nam", { year })}
        </p>
        <button type="button" onClick={() => moveFocus(shiftMonth(focusKey, 12), false)} aria-label={t("namSau")} className={YEAR_BTN}>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
      <div ref={gridRef} role="group" aria-label={t("cacThangNam", { year })} onKeyDown={onKeyDown} className="mt-2 grid grid-cols-3 gap-1">
        {Array.from({ length: 12 }, (_, i) => {
          const key = monthKey(year, i + 1);
          const busy = busyMonths.has(key);
          return (
            <button
              key={key}
              type="button"
              data-month={key}
              tabIndex={key === focusKey ? 0 : -1}
              onClick={() => onPick(key)}
              aria-label={`${monthTitle(key)}${busy ? t("coKeHoach") : ""}`}
              aria-pressed={key === month}
              aria-current={key === currentMonth ? "date" : undefined}
              className={cn("relative flex h-9 items-center justify-center rounded-md text-[12px] transition-colors", monthClass(key, month, currentMonth), FOCUS_RING)}
            >
              {t("thang", { value: i + 1 })}
              {busy && (
                <span aria-hidden className={cn("absolute bottom-1 h-1 w-1 rounded-full", key === month ? "bg-white" : "bg-blue-600")} />
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[12px] text-slate-500">
        <span aria-hidden className="h-1 w-1 shrink-0 rounded-full bg-blue-600" />
        {t("thangCoEpicViecTren")}
      </p>
    </section>
  );
}
