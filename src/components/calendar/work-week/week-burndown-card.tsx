"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import type { Ymd } from "@/lib/calendar-time";
import { weekBurndown } from "@/lib/work-week/burndown";
import type { WeekTask } from "@/lib/work-week/types";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// "Tiến độ tuần": % cả tuần của người đó (US = trung bình subtask; subtask có việc cha trong tuần không tính lại) so với
// nhịp + burndown theo ngày. Màu = trạng thái, luôn kèm chữ (Đúng nhịp / Chậm …).

const WeekBurndownChart = dynamic(() => import("./week-burndown-chart").then((m) => m.WeekBurndownChart), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse rounded-md bg-slate-50 motion-reduce:animate-none" />,
});

/** Chậm hơn nhịp quá ngưỡng này (điểm %) mới báo "Chậm nhịp"; trong ngưỡng = "Hơi chậm". */
const BEHIND_SLIGHT = 10;

type Pace = "ahead" | "slight" | "behind" | "none";

const PACE = (t: Translate): Record<Pace, { label: string; color: string; chip: string }> => ({
  ahead: { label: t("dungNhip"), color: "#10b981", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  slight: { label: t("hoiCham"), color: "#f59e0b", chip: "border-amber-200 bg-amber-50 text-amber-800" },
  behind: { label: t("chamNhip"), color: "#f43f5e", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  none: { label: t("chuaBatDauTuan"), color: "#2a78d6", chip: "border-slate-200 bg-slate-50 text-slate-600" },
});

function paceOf(done: number | null, expected: number | null): Pace {
  if (done == null || expected == null) return "none";
  if (done >= expected) return "ahead";
  return expected - done <= BEHIND_SLIGHT ? "slight" : "behind";
}

export function WeekBurndownCard({ tasks, days, today }: { tasks: readonly WeekTask[]; days: readonly Ymd[]; today: Ymd }) {
  const t = useTranslations("components.calendar.workWeek.weekBurndownCard");
  const bd = useMemo(() => weekBurndown(tasks, days, today), [tasks, days, today]);
  if (bd.done == null) return null;
  const pace = PACE(t)[paceOf(bd.done, bd.expected)];
  const gap = bd.expected == null ? null : bd.done - bd.expected;

  return (
    <figure className="rounded-md border border-slate-200 bg-white p-3" aria-labelledby="week-burndown-title" data-week-burndown>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="min-w-0">
          <figcaption id="week-burndown-title" className="text-[12px] font-medium text-slate-600">
            {t("tienDoTuan")}
          </figcaption>
          <p className="flex items-baseline gap-1.5">
            <span className="text-[28px] font-semibold leading-none tabular-nums text-slate-900" data-week-percent>
              {bd.done}%
            </span>
            <span className="text-[13px] text-slate-500">/ 100%</span>
          </p>
        </div>
        <div className="min-w-0 pt-0.5">
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${pace.chip}`}>
            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: pace.color }} />
            {pace.label}
          </span>
          {bd.expected != null && (
            <p className="mt-1 text-[12px] text-slate-600">
              {t("theoNhipHomNayNen")} <span className="font-semibold tabular-nums text-slate-800">{bd.expected}%</span>
              {gap != null && gap !== 0 && (
                <span className={gap > 0 ? "text-emerald-700" : "text-rose-700"}> {t("diem", { value: gap > 0 ? t("vuot", { gap }) : t("thieu", { value: -gap }) })}</span>
              )}
            </p>
          )}
        </div>
        <div className="ml-auto h-2 w-full self-center overflow-hidden rounded-full bg-slate-100 sm:w-48" aria-hidden>
          <div className="h-full origin-left rounded-full transition-transform duration-500 motion-reduce:transition-none" style={{ transform: `scaleX(${bd.done / 100})`, background: pace.color }} />
        </div>
      </div>
      <div className="mt-2 h-[150px]">
        <WeekBurndownChart points={bd.points} color={pace.color} today={today} />
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="w-4 border-t-2" style={{ borderColor: pace.color }} />
          {t("conLaiCuoiNgayBurndown")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="w-4 border-t-2 border-dashed border-slate-400" />
          {t("nhipCanDatVe0")}
        </span>
        <span>{t("uSViecCoSubtaskTrung")}</span>
      </p>
    </figure>
  );
}
