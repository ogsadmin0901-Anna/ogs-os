"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { THROUGHPUT_COLORS, type ThroughputSeries } from "@/lib/ceo/ceo-ai-model";

// Tab 7 «Quản trị bằng AI» (OGS-344) — biểu đồ cột đôi «Agent throughput» (recharts, nạp động ssr:false ở ceo-ai-view.tsx): mỗi cặp cột là
// 1 tài khoản bot, Thành công #3b795e · Lỗi #c36f5d (đúng mockup; màu là prop SVG — không đổi bằng CSS). Chữ do nơi gọi truyền vào (i18n).

export interface ThroughputPoint {
  key: string;
  label: string;
  success: number;
  failed: number;
}

const INITIAL_SIZE = { width: 1, height: 1 };
const AXIS_TICK = { fontSize: 11, fill: "#667a70" };
const GRID = "#e7eee4";
const TOOLTIP_STYLE = { background: "#fff", border: "1px solid #dce5dc", borderRadius: 8, color: "#172b25", fontSize: 12 };
const SERIES: readonly ThroughputSeries[] = ["success", "failed"];
const TICK_MAX = 14;

const shortLabel = (s: string) => (s.length > TICK_MAX ? `${s.slice(0, TICK_MAX - 1)}…` : s);

export function ThroughputChart({ data, labels }: { data: readonly ThroughputPoint[]; labels: Readonly<Record<ThroughputSeries, string>> }) {
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <BarChart data={[...data]} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="24%" barGap={3}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID }} interval={0} tickFormatter={shortLabel} height={36} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "rgba(59,121,94,0.06)" }}
          contentStyle={TOOLTIP_STYLE}
          formatter={(v, name) => [Number(v), labels[name as ThroughputSeries] ?? String(name)]}
        />
        {SERIES.map((s) => (
          <Bar key={s} dataKey={s} fill={THROUGHPUT_COLORS[s]} isAnimationActive={false} maxBarSize={28} radius={[3, 3, 0, 0]} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
