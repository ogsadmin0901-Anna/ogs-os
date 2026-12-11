"use client";

import { memo, useMemo, type RefObject } from "react";
import { weekdayShort, weekdayLong } from "@/lib/calendar-time";
import { nextMonth, pctOf, type TimelineScale } from "@/lib/timeline-scale";
import {
  monthEndDate,
  monthKeyOfDate,
  monthStartDate,
  rangeInScale,
  scaleDays,
  type DayZoom,
  type MonthKey,
} from "@/lib/timeline-month";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { useMonthTitle } from "@/components/spaces/use-timeline-month";

// Lưới Timeline khi xem theo TUẦN / THÁNG (cột ngày): header 2 tầng THÁNG / NGÀY, đường chia ngày (Thứ Hai đậm hơn,
// đầu tháng đậm nhất), cột T7 + CN tô nhạt. Kèm dải tô tháng đang chọn (dùng cho mọi mức thu phóng).
// Nhãn tháng dính mép trái vùng thời gian khi cuộn (tháng dài hơn khung khi xem theo tuần).
// memo: rê chuột trên dòng làm cả timeline render lại mỗi lần di chuột — hàng trăm ô ngày không cần vẽ lại.

function areaStyle(leftW: number) {
  return { left: `${leftW}px`, right: 0 };
}

function dayBox(day: Date, scale: TimelineScale) {
  const left = pctOf(day, scale);
  const right = pctOf(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1), scale);
  return { left: `${left}%`, width: `${right - left}%` };
}

const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Dải tô nhạt + viền 2 bên cho tháng đang chọn, xuyên header + mọi dòng (nằm dưới thanh). */
export function TimelineMonthBand({ scale, leftW, month }: { scale: TimelineScale; leftW: number; month: MonthKey }) {
  const from = monthStartDate(month);
  const to = monthEndDate(month);
  if (!rangeInScale(from, to, scale)) return null;
  const left = pctOf(from, scale);
  const right = pctOf(to, scale);
  return (
    <div aria-hidden className="pointer-events-none absolute bottom-0 top-0" style={areaStyle(leftW)}>
      <div className="relative h-full">
        <div
          data-month-band={month}
          className="absolute bottom-0 top-0 border-x border-blue-300/70 bg-blue-50/70"
          style={{ left: `${left}%`, width: `${right - left}%` }}
        />
      </div>
    </div>
  );
}

/** Đường chia ngày + cột cuối tuần. `areaRef` = vùng thời gian (kéo / giãn thanh đo bề rộng ở đây). */
export const TimelineDayGridLines = memo(function TimelineDayGridLines({ scale, leftW, areaRef }: { scale: TimelineScale; leftW: number; areaRef: RefObject<HTMLDivElement | null> }) {
  const days = useMemo(() => scaleDays(scale), [scale]);
  return (
    <div className="pointer-events-none absolute bottom-0 top-0" style={areaStyle(leftW)}>
      <div ref={areaRef} className="relative h-full">
        {days.map((d) => (isWeekend(d) ? <div key={`we${d.getTime()}`} className="absolute bottom-0 top-0 bg-slate-500/[0.06]" style={dayBox(d, scale)} /> : null))}
        {days.map((d, i) =>
          i === 0 ? null : (
            <div
              key={`d${d.getTime()}`}
              className={cn("absolute bottom-0 top-0 border-l", d.getDate() === 1 ? "border-slate-300" : d.getDay() === 1 ? "border-slate-200" : "border-slate-100")}
              style={{ left: `${pctOf(d, scale)}%` }}
            />
          ),
        )}
      </div>
    </div>
  );
});

interface TimelineDayHeaderProps {
  scale: TimelineScale;
  leftW: number;
  zoom: DayZoom;
  activeMonth: MonthKey;
}

/** Header 2 tầng: THÁNG (nhãn dính trái) + NGÀY ("T2 / 19" khi xem tháng, "Thứ 2, 19/10" khi xem tuần). */
export const TimelineDayHeader = memo(function TimelineDayHeader({ scale, leftW, zoom, activeMonth }: TimelineDayHeaderProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.timelineDayGrid");
  const monthTitle = useMonthTitle();
  const days = useMemo(() => scaleDays(scale), [scale]);
  const today = new Date();
  return (
    <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
      <div className="sticky left-0 z-30 flex items-end border-r border-slate-200 bg-white px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("work")}</div>
      <div className="relative">
        <div className="relative h-6 border-b border-slate-100">
          {scale.months.map((m) => {
            const key = monthKeyOfDate(m);
            const active = key === activeMonth;
            const left = pctOf(m, scale);
            const width = pctOf(nextMonth(m), scale) - left;
            return (
              <div
                key={m.getTime()}
                data-month={key}
                data-active={active || undefined}
                className={cn("absolute top-0 flex h-full items-center", active && "shadow-[inset_0_-2px_0_0_var(--brand-500)]")}
                style={{ left: `${left}%`, width: `${width}%` }}
              >
                {/* Không overflow-hidden: nhãn sticky cần cha không cắt mới dính được khi cuộn ngang. */}
                <span
                  className={cn("sticky truncate px-2 text-[11px] font-bold", active ? "text-blue-700" : "text-slate-700")}
                  style={{ left: leftW, maxWidth: "100%" }}
                >
                  {monthTitle(key)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="relative h-8">
          {days.map((d) => {
            const isToday = sameDay(d, today);
            const tone = isToday ? "text-blue-700" : isWeekend(d) ? "text-slate-500" : "text-slate-600";
            return (
              <div
                key={d.getTime()}
                title={`${weekdayLong(d.getDay(), locale)}, ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}${isToday ? t("homNay") : ""}`}
                className={cn("absolute top-0 flex h-full flex-col items-center justify-center overflow-hidden leading-tight tabular-nums", tone)}
                style={dayBox(d, scale)}
              >
                {zoom === "week" ? (
                  <span className={cn("whitespace-nowrap text-[11px]", isToday ? "font-bold" : "font-semibold")}>
                    {weekdayLong(d.getDay(), locale)}, {d.getDate()}/{d.getMonth() + 1}
                  </span>
                ) : (
                  <>
                    <span className="text-[10px] font-medium">{weekdayShort(d.getDay(), locale)}</span>
                    <span className={cn("text-[11px] font-bold", isToday && "flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-0.5 text-white")}>{d.getDate()}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
