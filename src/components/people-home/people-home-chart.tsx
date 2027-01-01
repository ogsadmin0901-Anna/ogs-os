"use client";

import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslations } from "next-intl";

// Biểu đồ cột ngang của Trang chủ People (OGS-198): nhân sự đang làm theo bộ phận / theo loại hợp đồng. Nhãn đã dịch ở máy chủ.
// Có bảng ẩn cho trình đọc màn hình (sr-only) cùng số liệu.

export interface PeopleChartBar {
  key: string;
  label: string;
  count: number;
  /** Nhóm "Chưa có phòng" / "Chưa có hợp đồng" — tô xám. */
  muted?: boolean;
}

const BAR = "var(--os-accent, #0f766e)";
const MUTED = "#cbd5e1";
const ROW_PX = 36;

export function PeopleHomeChart({ bars, chart }: { bars: readonly PeopleChartBar[]; chart: "department" | "contract" | "jobTitle" }) {
  const t = useTranslations("components.peopleHome");
  const data = bars.map((b) => ({ ...b }));
  const height = Math.max(120, data.length * ROW_PX + 16);
  return (
    <div data-people-chart={chart} className="min-w-0">
      <div aria-hidden>
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 36, bottom: 4, left: 4 }} barCategoryGap={8}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis
              type="category"
              dataKey="label"
              width={130}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: "#475569" }}
              tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)}
            />
            <Tooltip
              cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
              contentStyle={{ background: "#ffffff", border: "none", borderRadius: 8, boxShadow: "0 4px 12px -2px rgba(0, 0, 0, 0.12)", fontSize: 13 }}
              formatter={(value: unknown) => [t("soNguoi", { count: Number(value ?? 0) }), ""]}
              separator=""
            />
            <Bar dataKey="count" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {data.map((b) => (
                <Cell key={b.key} fill={b.muted ? MUTED : BAR} />
              ))}
              <LabelList dataKey="count" position="right" style={{ fontSize: 12, fill: "#0f172a", fontWeight: 600 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only">
        {bars.map((b) => (
          <li key={b.key}>{t("chartLabel", { name: b.label, count: b.count })}</li>
        ))}
      </ul>
    </div>
  );
}
