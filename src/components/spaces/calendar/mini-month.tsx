"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, calendarWeekStart, type Ymd } from "@/lib/calendar-time";
import { addMonths, formatLongDate, formatMonthTitle, inRange, isSameMonth, monthGridDays, monthStart, type DayRange } from "@/lib/calendar-month";
import { WEEKDAY_HEADERS_MON_FIRST, WEEKDAY_HEADERS_MON_FIRST_EN } from "./calendar-constants";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatSprintRange, type CalendarSprint } from "./calendar-sprints";
import { useTranslations } from "next-intl";

// Lịch tháng nhỏ trong popup chọn tuần (calendar-month-picker): ‹ › đổi tháng, hôm nay = tròn xanh đặc, ngày đang xem =
// tròn xanh nhạt, tuần đang xem tô nền xanh, khoảng ngày của sprint tô nền tím nhạt, ngày có khối = chấm nhỏ.
// Bấm ngày → lịch chính nhảy tới tuần chứa ngày đó.
// Bàn phím: 1 điểm Tab (roving tabindex), mũi tên / Home / End / PageUp / PageDown để di chuyển.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
const NAV_BTN = `inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 ${FOCUS_RING}`;

interface MiniMonthProps {
  /** Ngày lịch chính đang xem. */
  date: Ymd;
  today: Ymd;
  /** Tuần đang xem (tô nền xanh). */
  highlight: DayRange;
  /** Sprint của tuần đang xem (tô nền tím nhạt cả khoảng ngày). */
  sprint: CalendarSprint | null;
  /** Ngày có khối thời gian (trong dữ liệu đã tải). */
  busyDays: ReadonlySet<Ymd>;
  onPick: (day: Ymd) => void;
}

const KEY_STEPS: Record<string, (day: Ymd) => Ymd> = {
  ArrowLeft: (day) => addDays(day, -1),
  ArrowRight: (day) => addDays(day, 1),
  ArrowUp: (day) => addDays(day, -7),
  ArrowDown: (day) => addDays(day, 7),
  Home: (day) => calendarWeekStart(day),
  End: (day) => addDays(calendarWeekStart(day), 6),
  PageUp: (day) => addMonths(day, -1),
  PageDown: (day) => addMonths(day, 1),
};

function dayClass(day: Ymd, props: { today: Ymd; date: Ymd; outside: boolean }): string {
  if (day === props.today) return "bg-blue-600 font-semibold text-white hover:bg-blue-700";
  if (day === props.date) return "bg-blue-100 font-semibold text-blue-800 hover:bg-blue-200";
  return `${props.outside ? "text-slate-500" : "text-slate-800"} hover:bg-slate-100`;
}

/** Nền dải của 1 ô: tuần đang xem (xanh) ưu tiên hơn khoảng sprint (tím); bo tròn ở đầu / cuối dải hoặc đầu / cuối hàng. */
function bandClass(day: Ymd, column: number, week: DayRange, sprint: DayRange | null): string {
  const band = inRange(day, week) ? { range: week, color: "bg-blue-100/70" } : sprint && inRange(day, sprint) ? { range: sprint, color: "bg-violet-50" } : null;
  if (!band) return "";
  const left = column === 0 || day === band.range.from ? "rounded-l-full" : "";
  const right = column === 6 || day === band.range.to ? "rounded-r-full" : "";
  return `${band.color} ${left} ${right}`;
}

export function MiniMonth({ date, today, highlight, sprint, busyDays, onPick }: MiniMonthProps) {
  const t = useTranslations("components.spaces.calendar.miniMonth");
  const locale = useAppLocale();
  const [month, setMonth] = useState(() => monthStart(date));
  const [syncedDate, setSyncedDate] = useState(date);
  const [focusDay, setFocusDay] = useState(date);
  const gridRef = useRef<HTMLTableElement>(null);
  const pendingFocus = useRef(false);

  // Lịch chính đổi ngày → mini lịch theo về tháng đó (điều chỉnh state ngay khi render, không cần effect).
  if (syncedDate !== date) {
    setSyncedDate(date);
    setMonth(monthStart(date));
    setFocusDay(date);
  }

  const days = monthGridDays(month);
  const sprintRange = sprint ? { from: sprint.start, to: sprint.end } : null;
  // Điểm Tab duy nhất: ngày đang focus nếu thuộc tháng đang hiện, không thì ngày đang xem / ngày 1.
  const tabDay = isSameMonth(focusDay, month) ? focusDay : isSameMonth(date, month) ? date : month;

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-day="${tabDay}"]`)?.focus();
  }, [tabDay]);

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    const step = KEY_STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const next = step(tabDay);
    pendingFocus.current = true;
    setFocusDay(next);
    if (!isSameMonth(next, month)) setMonth(monthStart(next));
  };

  return (
    <section aria-label={t("lichThangNho")} className="select-none">
      <div className="flex items-center gap-1 pl-1.5">
        <p className="flex-1 text-[13px] font-semibold text-slate-800">{formatMonthTitle(month, locale)}</p>
        <button type="button" onClick={() => setMonth(addMonths(month, -1))} aria-label={t("lichNhoThangTruoc")} className={NAV_BTN}>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label={t("lichNhoThangSau")} className={NAV_BTN}>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
      <table ref={gridRef} onKeyDown={onKeyDown} className="mt-1 w-full table-fixed border-collapse">
        <thead>
          <tr>
            {(locale === "en" ? WEEKDAY_HEADERS_MON_FIRST_EN : WEEKDAY_HEADERS_MON_FIRST).map((label) => (
              <th key={label} scope="col" className="pb-1 text-center text-[10px] font-semibold text-slate-500">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }, (_, week) => (
            <tr key={week}>
              {days.slice(week * 7, week * 7 + 7).map((day, index) => {
                const outside = !isSameMonth(day, month);
                return (
                  <td key={day} className="p-0 text-center">
                    <div className={`flex justify-center py-px ${bandClass(day, index, highlight, sprintRange)}`}>
                      <button
                        type="button"
                        data-day={day}
                        tabIndex={day === tabDay ? 0 : -1}
                        onClick={() => {
                          setFocusDay(day);
                          onPick(day);
                        }}
                        aria-label={formatLongDate(day, locale)}
                        aria-current={day === today ? "date" : undefined}
                        aria-pressed={day === date}
                        className={`relative flex h-7 w-7 items-center justify-center rounded-full text-[11px] tabular-nums transition-colors ${dayClass(day, { today, date, outside })} ${FOCUS_RING}`}
                      >
                        {Number(day.slice(8))}
                        {busyDays.has(day) && (
                          <span
                            aria-hidden
                            className={`absolute bottom-0.5 h-1 w-1 rounded-full ${day === today ? "bg-white" : "bg-blue-600"}`}
                          />
                        )}
                      </button>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {sprint && (
        <p className="mt-1.5 flex items-center gap-1.5 px-1.5 text-[12px] text-slate-500">
          <span aria-hidden className="h-2.5 w-4 shrink-0 rounded-full bg-violet-100 ring-1 ring-violet-200" />
          <span className="truncate">
            <span className="font-medium text-slate-700">{sprint.name}</span> · {formatSprintRange(sprint, locale)}
          </span>
        </p>
      )}
    </section>
  );
}
