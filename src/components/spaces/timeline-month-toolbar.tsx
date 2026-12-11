"use client";

import { ChevronLeft, ChevronRight, ListFilter } from "lucide-react";
import { TimelineMonthPicker } from "@/components/spaces/timeline-month-picker";
import { useMonthTitle, type TimelineMonthNav } from "@/components/spaces/use-timeline-month";
import { TIMELINE_ZOOMS, type MonthKey } from "@/lib/timeline-month";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Thanh điều hướng đầu khung Timeline (kiểu Jira / Google Calendar): Hôm nay · ‹ Tháng 10/2026 ▾ › bên trái;
// "Chỉ việc trong tháng" + thu phóng Tuần / Tháng / Quý bên phải. Khung hẹp → xuống 2 hàng.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";
const OUTLINE_BTN = cn(
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors",
  FOCUS_RING,
);
const ICON_BTN = cn(
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200",
  FOCUS_RING,
);

interface TimelineMonthToolbarProps {
  nav: TimelineMonthNav;
  busyMonths: ReadonlySet<MonthKey>;
}

export function TimelineMonthToolbar({ nav, busyMonths }: TimelineMonthToolbarProps) {
  const t = useTranslations("components.spaces.timelineMonthToolbar");
  const monthTitle = useMonthTitle();
  const title = monthTitle(nav.month);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-3 py-2">
      <div role="group" aria-label={t("dieuHuongTheoThang")} className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={nav.goToday}
          title={t("veThangHienTai")}
          className={cn(OUTLINE_BTN, "mr-1 border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50 active:bg-slate-100")}
        >
          {t("homNay")}
        </button>
        <button type="button" onClick={() => nav.step(-1)} aria-label={t("thangTruoc")} title={t("thangTruoc")} className={ICON_BTN}>
          <ChevronLeft size={18} aria-hidden />
        </button>
        <button type="button" onClick={() => nav.step(1)} aria-label={t("thangSau")} title={t("thangSau")} className={ICON_BTN}>
          <ChevronRight size={18} aria-hidden />
        </button>
        <TimelineMonthPicker month={nav.month} currentMonth={nav.currentMonth} busyMonths={busyMonths} onPick={nav.goTo} />
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => nav.setOnlyInMonth(!nav.onlyInMonth)}
          aria-pressed={nav.onlyInMonth}
          title={t("chiHienEpicViecCo", { title })}
          className={cn(
            OUTLINE_BTN,
            nav.onlyInMonth
              ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-800",
          )}
        >
          <ListFilter size={14} aria-hidden className="shrink-0" />
          {t("chiViecTrongThang")}
        </button>
        <div role="group" aria-label={t("thangThoiGian")} className="inline-flex h-8 shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 p-0.5">
          {TIMELINE_ZOOMS.map((z) => {
            const active = nav.zoom === z.value;
            return (
              <button
                key={z.value}
                type="button"
                onClick={() => nav.setZoom(z.value)}
                aria-pressed={active}
                title={t(`zoomTitle.${z.value}`)}
                className={cn(
                  "inline-flex h-full min-w-12 items-center justify-center rounded px-2.5 text-[13px] font-medium transition-colors",
                  active ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.12)] ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900",
                  FOCUS_RING,
                )}
              >
                {t(`zoom.${z.value}`)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
