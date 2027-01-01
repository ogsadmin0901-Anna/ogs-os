"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslations } from "next-intl";

// Biểu đồ cột "Nhân sự mới / nghỉ theo tháng" của tab Tổng quan People (OGS-417). Nhãn tháng dựng ở đây ("MM/YY"); có danh sách ẩn cho
// trình đọc màn hình (sr-only) cùng số liệu.

export interface JoinLeaveBar {
  month: string;
  joined: number;
  left: number;
}

const JOINED = "var(--os-accent, #0f766e)";
const LEFT = "#f97316";

const shortMonth = (m: string) => `${m.slice(5, 7)}/${m.slice(2, 4)}`;

export function PeopleJoinLeaveChart({ rows }: { rows: readonly JoinLeaveBar[] }) {
  const t = useTranslations("components.peopleHome.studio.charts");
  const data = rows.map((r) => ({ ...r, label: shortMonth(r.month) }));
  return (
    <div data-people-chart="joinLeave" className="min-w-0">
      <div aria-hidden>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} barGap={2} barCategoryGap="24%">
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#475569" }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#475569" }} width={44} />
            <Tooltip
              cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
              contentStyle={{ background: "#ffffff", border: "none", borderRadius: 8, boxShadow: "0 4px 12px -2px rgba(0, 0, 0, 0.12)", fontSize: 13 }}
            />
            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="joined" name={t("joined")} fill={JOINED} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="left" name={t("left")} fill={LEFT} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only">
        {rows.map((r) => (
          <li key={r.month}>{t("joinLeaveLabel", { month: shortMonth(r.month), joined: r.joined, left: r.left })}</li>
        ))}
      </ul>
    </div>
  );
}
