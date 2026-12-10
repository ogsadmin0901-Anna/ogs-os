"use client";

import { useEffect, useState, type RefObject } from "react";
import { isoWeek, monthLabel, nextMonth, pctOf, diffDays, type TimelineScale } from "@/lib/timeline-scale";
import { localDayStart, monthKeyOfDate } from "@/lib/timeline-month";
import { useTranslations } from "next-intl";

// Khung lưới Timeline space: đường tháng/tuần nền, vạch hôm nay, header 2 tầng THÁNG / TUẦN.
// Tách khỏi space-timeline.tsx; dùng chung cho chế độ thường và chế độ xem theo goal (thang vừa khít goal).

const MS_DAY = 86_400_000;

/**
 * Nhãn tuần theo bề rộng 1 tuần: đủ "W36 · 31/8 → 6/9" / gọn "W36 · 31/8" / chỉ "W36" /
 * "sparse" = "W36" cách 1 tuần (goal dài vẫn vừa màn) / không nhãn.
 */
export type WeekLabelMode = "full" | "compact" | "number" | "sparse" | "none";

export function weekLabelMode(weekPx: number): WeekLabelMode {
  if (weekPx >= 60) return "full";
  if (weekPx >= 36) return "compact";
  if (weekPx >= 30) return "number";
  if (weekPx >= 14) return "sparse";
  return "none";
}

/** Bề rộng nhìn thấy (clientWidth) của 1 phần tử, theo dõi khi đổi cỡ. null = chưa đo. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

function areaStyle(leftW: number) {
  return { left: `${leftW}px`, right: 0 };
}

/** Đường tháng (đậm) + tuần (nhạt). `areaRef` = vùng thời gian luôn có mặt → kéo/giãn thanh đo bề rộng ở đây. */
export function TimelineGridLines({ scale, weekLines, leftW, areaRef }: {
  scale: TimelineScale;
  weekLines: Date[];
  leftW: number;
  areaRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="pointer-events-none absolute bottom-0 top-0" style={areaStyle(leftW)}>
      <div ref={areaRef} className="relative h-full">
        {scale.months.map((m, i) => <div key={`m${i}`} className="absolute bottom-0 top-0 border-l border-slate-300" style={{ left: `${pctOf(m, scale)}%` }} />)}
        {weekLines.map((w, i) => <div key={`w${i}`} className="absolute bottom-0 top-0 border-l border-dashed border-slate-200" style={{ left: `${pctOf(w, scale)}%` }} />)}
      </div>
    </div>
  );
}

/**
 * Vạch hôm nay xuyên suốt, ở mép trái cột HÔM NAY (00:00 giờ máy — không lấy giờ hiện tại: diffDays làm tròn nên sau 12:00
 * vạch nhảy sang mép cột ngày mai). Ẩn khi hôm nay nằm ngoài thang.
 */
export function TimelineTodayLine({ scale, leftW }: { scale: TimelineScale; leftW: number }) {
  const today = localDayStart(new Date());
  const pct = scale.totalDays > 0 ? (diffDays(scale.timelineStart, today) / scale.totalDays) * 100 : -1;
  if (pct < 0 || pct >= 100) return null;
  return (
    <div className="pointer-events-none absolute bottom-0 top-0 z-20" style={areaStyle(leftW)}>
      <div data-today-line className="absolute bottom-0 top-0 w-px bg-blue-500" style={{ left: `${pct}%` }} />
    </div>
  );
}

/** Header 2 tầng: THÁNG (trên) + TUẦN (dưới). Nhãn tuần gọn dần theo bề rộng tuần (thang theo goal). Tháng đang chọn: chữ xanh + gạch chân. */
export function TimelineHeader({ scale, weekLines, leftW, weekLabels = "full", activeMonth }: {
  scale: TimelineScale;
  weekLines: Date[];
  leftW: number;
  weekLabels?: WeekLabelMode;
  /** "YYYY-MM" của tháng đang chọn trên thanh điều hướng. */
  activeMonth?: string;
}) {
  const t = useTranslations("components.spaces.timelineGridHeader");
  // Thang bắt đầu đúng Thứ Hai (thang theo goal) → tuần đầu cũng có nhãn.
  const allWeeks = scale.timelineStart.getDay() === 1 ? [scale.timelineStart, ...weekLines] : weekLines;
  const weekStarts = weekLabels === "sparse" ? allWeeks.filter((wk) => isoWeek(wk) % 2 === 0) : allWeeks;
  return (
    <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
      <div className="sticky left-0 z-30 flex items-end border-r border-slate-200 bg-white px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("work")}</div>
      <div className="relative">
        <div className="relative h-6 border-b border-slate-100">
          {scale.months.map((m, i) => {
            const left = pctOf(m, scale);
            const width = pctOf(nextMonth(m), scale) - left;
            const key = monthKeyOfDate(m);
            const active = key === activeMonth;
            return (
              <div key={i} data-month={key} data-active={active || undefined} style={{ left: `${left}%`, width: `${width}%` }}
                className={`absolute top-0 flex h-full items-center justify-center overflow-hidden px-1 text-[11px] font-bold ${active ? "text-blue-700 shadow-[inset_0_-2px_0_0_var(--brand-500)]" : "text-slate-700"}`}>
                <span className="truncate">{monthLabel(m)}</span>
              </div>
            );
          })}
        </div>
        <div className="relative h-7">
          {weekLabels !== "none" && weekStarts.map((wk, i) => {
            const center = (pctOf(wk, scale) + pctOf(new Date(wk.getTime() + 7 * MS_DAY), scale)) / 2;
            const last = new Date(wk.getTime() + 6 * MS_DAY);
            return (
              <div key={i} className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center leading-tight" style={{ left: `${center}%` }}>
                <span className="text-[10px] font-bold text-slate-600">W{isoWeek(wk)}</span>
                {(weekLabels === "full" || weekLabels === "compact") && (
                  <span className="whitespace-nowrap text-[9px] font-medium tabular-nums text-slate-500">
                    {weekLabels === "compact" ? `${wk.getDate()}/${wk.getMonth() + 1}` : `${wk.getDate()}/${wk.getMonth() + 1} → ${last.getDate()}/${last.getMonth() + 1}`}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
