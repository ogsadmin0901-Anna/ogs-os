"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { CHART_INK } from "@/components/calendar/chart-ink";
import { TIME_KINDS, type Allocation, type MonthWeek, type TimeKind } from "@/lib/time-insight/types";
import { KIND_META, fmtHours, weekLabel, weekShort } from "./time-insight-format";
import { useTranslations } from "next-intl";

// Giờ theo tuần của tháng, xếp chồng theo loại thời gian (recharts — nạp động ssr:false). 1 trục (giờ), thứ tự loại cố
// định (TIME_KINDS), khe 2px màu nền giữa các đoạn; hover 1 cột → tooltip từng loại + tổng. Chú thích ở thẻ cha.

const AXIS_TICK = { fontSize: 11, fill: CHART_INK.axis };
const INITIAL_SIZE = { width: 1, height: 1 };
const SURFACE = "#ffffff";

type Row = { label: string; week: MonthWeek; total: number } & Record<TimeKind, number>;

export function AllocationWeekChart({ allocation, weeks, kinds }: { allocation: Allocation; weeks: readonly MonthWeek[]; kinds: readonly TimeKind[] }) {
  const tTimeInsightFormat = useTranslations("components.calendar.timeInsight.timeInsightFormat");
  const t = useTranslations("components.calendar.timeInsight.allocationWeekChart");
  const data: Row[] = weeks.map((week, i) => {
    const row = allocation.byWeek[i];
    // Giờ (số thực) cho trục; tooltip đọc phút gốc.
    const hours = Object.fromEntries(TIME_KINDS.map((k) => [k, (row?.byKind[k] ?? 0) / 60])) as Record<TimeKind, number>;
    return { label: weekShort(week), week, total: row?.totalMinutes ?? 0, ...hours };
  });
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CHART_INK.baseline }} tickMargin={6} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={36} allowDecimals={false} tickFormatter={(v: number) => `${v}h`} />
        <Tooltip
          cursor={{ fill: CHART_INK.cursor }}
          content={(props: TooltipContentProps) => {
            const row = props.payload?.[0]?.payload as Row | undefined;
            if (!props.active || !row) return null;
            const index = weeks.findIndex((w) => w.key === row.week.key);
            const byKind = allocation.byWeek[index]?.byKind;
            return (
              <div className="min-w-[180px] rounded-md border border-slate-200 bg-white px-3 py-2 text-[12px] shadow-[0_8px_24px_-8px_rgba(15,23,42,0.25)]">
                <p className="font-semibold text-slate-800">{weekLabel(tTimeInsightFormat, row.week)}</p>
                {row.total === 0 && <p className="mt-1 text-slate-500">{t("chuaCoSuKien")}</p>}
                {kinds
                  .filter((k) => (byKind?.[k] ?? 0) > 0)
                  .map((k) => (
                    <p key={k} className="mt-1 flex items-center gap-2">
                      <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: KIND_META(tTimeInsightFormat)[k].color }} />
                      <span className="text-slate-600">{KIND_META(tTimeInsightFormat)[k].label}</span>
                      <span className="ml-auto pl-3 font-semibold tabular-nums text-slate-900">{fmtHours(byKind?.[k] ?? 0)}</span>
                    </p>
                  ))}
                {row.total > 0 && (
                  <p className="mt-1.5 flex border-t border-slate-100 pt-1.5 text-slate-600">
                    {t("tong")} <span className="ml-auto font-semibold tabular-nums text-slate-900">{fmtHours(row.total)}</span>
                  </p>
                )}
              </div>
            );
          }}
        />
        {kinds.map((k) => (
          <Bar key={k} dataKey={k} stackId="time" fill={KIND_META(tTimeInsightFormat)[k].color} stroke={SURFACE} strokeWidth={2} isAnimationActive={false} maxBarSize={56} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
