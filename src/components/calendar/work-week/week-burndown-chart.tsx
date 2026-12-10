"use client";

import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { AppLocale } from "@/i18n/locale";
import { dayOfWeek, formatDayMonth, weekdayShort } from "@/lib/calendar-time";
import type { BurndownPoint } from "@/lib/work-week/burndown";
import { CHART_INK } from "@/components/calendar/chart-ink";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Burndown tuần (recharts — nạp động ssr:false): % còn lại cuối từng ngày (vùng) so với đường nhịp (nét đứt) về 0 ở ngày làm
// việc cuối tuần. 1 trục 0–100%; tooltip: còn lại / đã xong / theo nhịp.

const AXIS_TICK = { fontSize: 11, fill: CHART_INK.axis };
const IDEAL_COLOR = "#94a3b8";
const INITIAL_SIZE = { width: 1, height: 1 };

interface ChartPoint extends BurndownPoint {
  label: string;
}

const dayLabel = (date: string, locale: AppLocale) =>
  locale === "en" ? `${weekdayShort(dayOfWeek(date), locale)} ${formatDayMonth(date, locale)}` : `${weekdayShort(dayOfWeek(date))} ${date.slice(8, 10)}/${date.slice(5, 7)}`;

export function WeekBurndownChart({ points, color, today }: { points: readonly BurndownPoint[]; color: string; today: string | null }) {
  const locale = useAppLocale();
  const t = useTranslations("components.calendar.workWeek.weekBurndownChart");
  const data: ChartPoint[] = points.map((p) => ({ ...p, label: weekdayShort(dayOfWeek(p.date), locale) }));
  const todayLabel = today && points.some((p) => p.date === today) ? weekdayShort(dayOfWeek(today), locale) : null;
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="week-burndown-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.18} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CHART_INK.baseline }} tickMargin={6} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v}%`} width={40} />
        {todayLabel && <ReferenceLine x={todayLabel} stroke={CHART_INK.axis} strokeDasharray="2 3" label={{ value: t("homNay"), position: "insideTopRight", fontSize: 10, fill: CHART_INK.axis }} />}
        <Tooltip
          cursor={{ stroke: CHART_INK.baseline }}
          content={(props: TooltipContentProps) => {
            const p = props.payload?.[0]?.payload as ChartPoint | undefined;
            if (!props.active || !p) return null;
            return (
              <div className="min-w-[170px] rounded-md border border-slate-200 bg-white px-3 py-2 text-[12px] shadow-[0_8px_24px_-8px_rgba(15,23,42,0.25)]">
                <p className="font-semibold text-slate-800">{dayLabel(p.date, locale)}</p>
                {p.remaining == null ? (
                  <p className="mt-1 text-slate-500">{t("chuaToi")}</p>
                ) : (
                  <p className="mt-1 flex items-center gap-2">
                    <span aria-hidden className="w-3 border-t-2" style={{ borderColor: color }} />
                    <span className="font-semibold tabular-nums text-slate-900">{t("con", { remaining: p.remaining })}</span>
                    <span className="ml-auto pl-3 text-slate-500">{t("xong", { value: 100 - p.remaining })}</span>
                  </p>
                )}
                <p className="mt-1 flex items-center gap-2">
                  <span aria-hidden className="w-3 border-t-2 border-dashed" style={{ borderColor: IDEAL_COLOR }} />
                  <span className="tabular-nums text-slate-700">{t("nhipCon", { ideal: p.ideal })}</span>
                </p>
              </div>
            );
          }}
        />
        <Line type="linear" dataKey="ideal" stroke={IDEAL_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} />
        <Area
          type="linear"
          dataKey="remaining"
          stroke={color}
          strokeWidth={2}
          fill="url(#week-burndown-fill)"
          dot={{ r: 3, fill: color, stroke: "#fff", strokeWidth: 1.5 }}
          activeDot={{ r: 4, fill: color, stroke: "#fff", strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
