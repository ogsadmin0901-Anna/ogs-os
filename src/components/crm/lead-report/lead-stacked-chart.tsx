"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { ReactNode } from "react";
import { CHART_INK, SeriesKeyMark } from "@/components/sales/reports/report-ui";
import { useTranslations } from "next-intl";

// Cột chồng dùng chung cho 4 biểu đồ dashboard Khai thác KH (recharts — nạp động ssr:false).
// 1 trục; series[0] nằm DƯỚI cùng; khe 2px giữa các đoạn (viền màu nền); bo 4px đầu cột ở đoạn trên cùng;
// tooltip liệt kê mọi đoạn (trên → dưới) + tổng + phần thêm; bấm 1 đoạn → onSelect (mở danh sách deal).

export interface StackSeries {
  key: string;
  label: string;
  color: string;
}

export interface StackDatum {
  bucket: string;
  label: string;
  values: Record<string, number>;
}

/** Cột đếm đứng cạnh cột chồng (vd Số lead) — trục phải riêng vì khác đơn vị. Giá trị lấy từ values[key]. */
export interface CountSeries extends StackSeries {
  format: (v: number) => string;
}

const AXIS_TICK = { fontSize: 11, fill: CHART_INK.axis };
const INITIAL_SIZE = { width: 1, height: 1 };
const SURFACE = "#ffffff";

export function LeadStackedChart({
  data,
  series,
  formatValue,
  formatAxis,
  title,
  extra,
  onSelect,
  count,
}: {
  data: StackDatum[];
  series: StackSeries[];
  /** Cột đếm cạnh cột chồng (trục phải). Bấm → onSelect(bucket, count.key). */
  count?: CountSeries;
  formatValue: (v: number) => string;
  formatAxis: (v: number) => string;
  /** Tiêu đề tooltip theo bucket. */
  title: (bucket: string) => string;
  /** Dòng thêm cuối tooltip (vd Q-lead rate / Win rate / stage). */
  extra?: (bucket: string) => ReactNode;
  onSelect?: (bucket: string, seriesKey: string) => void;
}) {
  const keys = count ? [...series.map((s) => s.key), count.key] : series.map((s) => s.key);
  const rows = data.map((d) => ({ bucket: d.bucket, label: d.label, ...Object.fromEntries(keys.map((k) => [k, d.values[k] ?? 0])) }));
  const lastKey = series[series.length - 1]?.key;
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="24%">
        <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CHART_INK.baseline }} interval="preserveStartEnd" minTickGap={10} />
        <YAxis yAxisId="main" tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => formatAxis(v)} allowDecimals={false} />
        {count && <YAxis yAxisId="count" orientation="right" tick={AXIS_TICK} tickLine={false} axisLine={false} width={32} tickFormatter={(v: number) => count.format(v)} allowDecimals={false} />}
        <Tooltip
          cursor={{ fill: CHART_INK.cursor }}
          content={(p: TooltipContentProps) => (
            <StackTooltip active={p.active} payload={p.payload} series={series} formatValue={formatValue} title={title} extra={extra} count={count} />
          )}
        />
        {count && (
          <Bar
            yAxisId="count"
            dataKey={count.key}
            name={count.label}
            fill={count.color}
            stroke={SURFACE}
            strokeWidth={1}
            maxBarSize={32}
            radius={[4, 4, 0, 0]}
            cursor={onSelect ? "pointer" : undefined}
            onClick={onSelect ? (d: { payload?: { bucket?: string } }) => d.payload?.bucket && onSelect(d.payload.bucket, count.key) : undefined}
            isAnimationActive={false}
          />
        )}
        {series.map((s) => (
          <Bar
            key={s.key}
            yAxisId="main"
            dataKey={s.key}
            name={s.label}
            stackId="stack"
            fill={s.color}
            stroke={SURFACE}
            strokeWidth={1}
            maxBarSize={32}
            radius={s.key === lastKey ? [4, 4, 0, 0] : 0}
            cursor={onSelect ? "pointer" : undefined}
            onClick={onSelect ? (d: { payload?: { bucket?: string } }) => d.payload?.bucket && onSelect(d.payload.bucket, s.key) : undefined}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function StackTooltip({
  active,
  payload,
  series,
  formatValue,
  title,
  extra,
  count,
}: {
  active?: boolean;
  payload?: TooltipContentProps["payload"];
  series: StackSeries[];
  formatValue: (v: number) => string;
  title: (bucket: string) => string;
  extra?: (bucket: string) => ReactNode;
  count?: CountSeries;
}) {
  const t = useTranslations("components.crm.leadReport.chart");
  const point = payload?.[0]?.payload as ({ bucket: string } & Record<string, number>) | undefined;
  if (!active || !point) return null;
  const total = series.reduce((s, x) => s + (Number(point[x.key]) || 0), 0);
  return (
    <div className="min-w-[210px] max-w-[300px] rounded-md border border-slate-200 bg-white px-3 py-2 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.25)]">
      <p className="text-[12px] font-semibold text-slate-800">{title(point.bucket)}</p>
      <ul className="mt-1.5 space-y-1">
        {[...series].reverse().map((s) => (
          <li key={s.key} className="flex items-center gap-2 text-[12px]">
            <SeriesKeyMark color={s.color} shape="bar" />
            <span className="truncate text-slate-600">{s.label}</span>
            <span className="ml-auto pl-3 font-semibold tabular-nums text-slate-900">{formatValue(Number(point[s.key]) || 0)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 flex justify-between border-t border-slate-100 pt-1.5 text-[12px] text-slate-600">
        <span>{t("tong")}</span>
        <span className="font-semibold tabular-nums text-slate-900">{formatValue(total)}</span>
      </p>
      {count && (
        <p className="mt-1 flex items-center gap-2 text-[12px] text-slate-600">
          <SeriesKeyMark color={count.color} shape="bar" />
          <span>{count.label}</span>
          <span className="ml-auto font-semibold tabular-nums text-slate-900">{count.format(Number(point[count.key]) || 0)}</span>
        </p>
      )}
      {extra && <div className="mt-1 text-[11px] text-slate-500">{extra(point.bucket)}</div>}
    </div>
  );
}
