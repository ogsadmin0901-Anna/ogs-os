"use client";

import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// 4 biểu đồ recharts của tab Dòng tiền & Công nợ (OGS-340) — nạp động ssr:false ở ceo-cash-charts-panel.tsx. Chữ / định dạng do nơi gọi
// truyền vào (đã qua i18n). Nền sáng như các khối khác của tab.

export const CASH_CHART_COLOR = {
  inflow: "#16a34a",
  outflow: "#f97316",
  net: "#0f172a",
  receivable: "#2563eb",
  payable: "#f97316",
  budget: "#94a3b8",
  spent: "#16a34a",
  grid: "#e2e8f0",
  muted: "#64748b",
} as const;

const AXIS_TICK = { fontSize: 11, fill: CASH_CHART_COLOR.muted };
const INITIAL_SIZE = { width: 1, height: 1 };
const TOOLTIP_STYLE = { borderRadius: 8, fontSize: 12, borderColor: CASH_CHART_COLOR.grid };
const LEGEND_STYLE = { fontSize: 12 };

export interface CashChartSeries {
  key: string;
  label: string;
  color: string;
  /** "bar" (mặc định) hoặc "line" (đường, vd Dòng tiền thuần). */
  kind?: "bar" | "line";
}

/** Biểu đồ cột nhóm (+ đường tuỳ chọn) dùng chung cho 4 khối: trục X = `label` của từng điểm. */
export function CashBarChart({
  data,
  series,
  formatMoney,
  formatAxis,
}: {
  data: readonly Record<string, string | number>[];
  series: readonly CashChartSeries[];
  formatMoney: (v: number) => string;
  formatAxis: (v: number) => string;
}) {
  const hasLine = series.some((s) => s.kind === "line");
  const labelOf = new Map(series.map((s) => [s.key, s.label]));
  const Chart = hasLine ? ComposedChart : BarChart;
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <Chart data={[...data]} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={CASH_CHART_COLOR.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CASH_CHART_COLOR.grid }} interval="preserveStartEnd" minTickGap={6} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={60} tickFormatter={(v: number) => formatAxis(v)} />
        <Tooltip
          cursor={{ fill: "rgba(15,23,42,0.04)" }}
          contentStyle={TOOLTIP_STYLE}
          formatter={(v, name) => [formatMoney(Number(v)), labelOf.get(String(name)) ?? String(name)]}
        />
        <Legend wrapperStyle={LEGEND_STYLE} formatter={(value) => labelOf.get(String(value)) ?? String(value)} />
        {series.map((s) =>
          s.kind === "line" ? (
            <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
          ) : (
            <Bar key={s.key} dataKey={s.key} fill={s.color} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          ),
        )}
      </Chart>
    </ResponsiveContainer>
  );
}
