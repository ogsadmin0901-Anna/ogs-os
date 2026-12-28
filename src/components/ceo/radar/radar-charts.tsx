"use client";

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { RadarTier } from "@/lib/ceo/radar-model";
import { RADAR_COLOR } from "@/components/ceo/radar/radar-ui";

// Biểu đồ recharts của CEO Radar (OGS-303) — nạp động ssr:false ở radar-tiers.tsx (Tab 1). Tab 2 (OGS-363) vẽ cột đôi bằng HTML (radar-blocks.tsx). Chữ / định dạng do nơi gọi truyền vào (đã qua i18n).

const AXIS_TICK = { fontSize: 11, fill: RADAR_COLOR.muted };
const INITIAL_SIZE = { width: 1, height: 1 };
const TOOLTIP_STYLE = { background: "#152218", border: "1px solid #3d5a44", borderRadius: 8, color: "#e6f2df", fontSize: 12 };

export function TierDonut({ counts, labelOf }: { counts: Record<RadarTier, number>; labelOf: (tier: RadarTier) => string }) {
  const data = (["A", "B", "C"] as const).filter((t) => counts[t] > 0).map((t) => ({ tier: t, name: labelOf(t), value: counts[t] }));
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="90%" paddingAngle={2} stroke="none" isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.tier} fill={RADAR_COLOR.tier[d.tier]} />
          ))}
        </Pie>
        <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={{ color: "#e6f2df" }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export interface IncomePoint {
  label: string;
  received: number;
  expected: number;
}

export function IncomeChart({
  data,
  receivedLabel,
  expectedLabel,
  formatMoney,
  formatAxis,
  axisWidth = 56,
}: {
  data: IncomePoint[];
  receivedLabel: string;
  expectedLabel: string;
  formatMoney: (v: number) => string;
  formatAxis: (v: number) => string;
  /** Bề rộng trục tiền (px). Mặc định 56 cho số rút gọn; trục đủ chữ số cần rộng hơn. */
  axisWidth?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={RADAR_COLOR.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: RADAR_COLOR.grid }} interval="preserveStartEnd" minTickGap={6} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={axisWidth} tickFormatter={(v: number) => formatAxis(v)} />
        <Tooltip
          cursor={{ fill: "rgba(197,242,122,0.06)" }}
          contentStyle={TOOLTIP_STYLE}
          formatter={(v, name) => [formatMoney(Number(v)), name === "received" ? receivedLabel : expectedLabel]}
        />
        <Bar dataKey="received" stackId="in" fill={RADAR_COLOR.received} isAnimationActive={false} />
        <Bar dataKey="expected" stackId="in" fill={RADAR_COLOR.expected} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ClientsChart({
  data,
  target,
  targetLabel,
  seriesLabel,
}: {
  data: { label: string; clients: number }[];
  target: number;
  targetLabel: string;
  seriesLabel: string;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <BarChart data={data} margin={{ top: 18, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={RADAR_COLOR.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: RADAR_COLOR.grid }} interval="preserveStartEnd" minTickGap={6} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={32} allowDecimals={false} domain={[0, (max: number) => Math.max(max, target)]} />
        <Tooltip cursor={{ fill: "rgba(197,242,122,0.06)" }} contentStyle={TOOLTIP_STYLE} formatter={(v) => [String(v), seriesLabel]} />
        <Bar dataKey="clients" fill={RADAR_COLOR.tier.B} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        {target > 0 && (
          <ReferenceLine
            y={target}
            stroke={RADAR_COLOR.accent}
            strokeDasharray="4 4"
            label={{ value: targetLabel, position: "insideTopRight", fill: RADAR_COLOR.accent, fontSize: 11 }}
          />
        )}
      </BarChart>
    </ResponsiveContainer>
  );
}
