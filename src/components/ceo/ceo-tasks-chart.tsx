"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CEO_DELIVERY_COLORS } from "@/lib/ceo/ceo-tasks-model";

// Tab 5 «Hiệu suất công việc» (OGS-342) — biểu đồ cột chồng Delivery (recharts, nạp động ssr:false ở ceo-tasks-view.tsx). 3 màu theo mockup
// (màu là prop SVG — không đổi bằng CSS): Done đúng hạn #3b795e · Done trễ #cbb375 · Quá hạn mở #ba6755. Bấm 1 đoạn cột → `onPick`
// (mở trang Công việc lọc đúng mục + loại). Chữ do nơi gọi truyền vào (đã qua i18n).

export type DeliverySegment = "ontime" | "late" | "overdue";


export interface DeliveryPoint {
  key: string;
  label: string;
  ontime: number;
  late: number;
  overdue: number;
}

const INITIAL_SIZE = { width: 1, height: 1 };
const AXIS_TICK = { fontSize: 11, fill: "#667a70" };
const GRID = "#e7eee4";
const TOOLTIP_STYLE = { background: "#fff", border: "1px solid #dce5dc", borderRadius: 8, color: "#172b25", fontSize: 12 };
const SEGMENTS: readonly DeliverySegment[] = ["ontime", "late", "overdue"];
const TICK_MAX = 14;

const shortLabel = (s: string) => (s.length > TICK_MAX ? `${s.slice(0, TICK_MAX - 1)}…` : s);

export function DeliveryChart({
  data,
  labels,
  onPick,
}: {
  data: readonly DeliveryPoint[];
  labels: Readonly<Record<DeliverySegment, string>>;
  onPick: (point: DeliveryPoint, segment: DeliverySegment) => void;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <BarChart data={[...data]} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID }} interval={0} tickFormatter={shortLabel} height={36} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "rgba(59,121,94,0.06)" }}
          contentStyle={TOOLTIP_STYLE}
          formatter={(v, name) => [Number(v), labels[name as DeliverySegment] ?? String(name)]}
        />
        {SEGMENTS.map((seg) => (
          <Bar
            key={seg}
            dataKey={seg}
            stackId="delivery"
            fill={CEO_DELIVERY_COLORS[seg]}
            isAnimationActive={false}
            maxBarSize={44}
            cursor="pointer"
            onClick={(_, index) => {
              const point = data[index];
              if (point && point[seg] > 0) onPick(point, seg);
            }}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
