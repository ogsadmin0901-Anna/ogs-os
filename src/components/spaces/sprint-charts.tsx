"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";

interface SprintMetric {
  id: string; name: string; status: string;
  totalPoints: number; completedPoints: number;
  totalStories: number; completedStories: number;
  startDate: Date | null; endDate: Date | null;
}

interface BurndownPoint {
  day: number;
  remaining: number;
  ideal: number;
}

interface SprintBurndownData {
  totalPoints: number;
  days: number;
  series: BurndownPoint[];
}

interface SprintBurndownProps {
  name: string;
  data: SprintBurndownData | null;
}

export function SprintBurndown({ name, data }: SprintBurndownProps) {
  if (!data || data.series.length === 0) {
    return (
      <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <CardHeader className="pb-2"><CardTitle className="text-[13px] font-medium text-slate-500">Burndown — {name}</CardTitle></CardHeader>
        <CardContent><p className="py-6 text-center text-[12px] text-slate-400">Chưa có sprint đang chạy</p></CardContent>
      </Card>
    );
  }

  const chartData = data.series.map((p) => ({
    day: `Ngày ${p.day}`,
    remaining: p.remaining,
    ideal: p.ideal,
  }));

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2"><CardTitle className="text-[13px] font-medium text-slate-500">Burndown — {name}</CardTitle></CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: "#94a3b8" }} />
            <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e2e8f0" }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Line type="monotone" dataKey="ideal" stroke="#94a3b8" strokeDasharray="5 5" strokeWidth={1.5} dot={false} name="Lý tưởng" />
            <Line type="monotone" dataKey="remaining" stroke="var(--brand-500)" strokeWidth={2} dot={{ r: 2 }} name="Thực tế" connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

export function SprintVelocity({ metrics }: { metrics: SprintMetric[] }) {
  const completed = metrics.filter((m) => m.status === "COMPLETED" || m.status === "ACTIVE");
  if (completed.length === 0) return null;

  const data = completed.map((s) => ({
    name: s.name.length > 15 ? s.name.slice(0, 15) + "…" : s.name,
    completed: s.completedPoints,
    total: s.totalPoints,
  }));

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2"><CardTitle className="text-[13px] font-medium text-slate-500">Sprint Velocity</CardTitle></CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#94a3b8" }} />
            <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e2e8f0" }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="completed" fill="#22c55e" radius={[4, 4, 0, 0]} name="Completed pts" />
            <Bar dataKey="total" fill="#e2e8f0" radius={[4, 4, 0, 0]} name="Total pts" />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
