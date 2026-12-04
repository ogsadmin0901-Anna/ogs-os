"use client";

import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface BugsByStatusChartProps {
  data: { status: string; count: number }[];
}

const STATUS_COLORS: Record<string, string> = {
  NEW: "var(--brand-500)",
  IN_PROGRESS: "#f59e0b",
  RESOLVED: "#22c55e",
};

const STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  IN_PROGRESS: "In Progress",
  RESOLVED: "Resolved",
};

export function BugsByStatusChart({ data }: BugsByStatusChartProps) {
  const chartData = data.filter((d) => d.count > 0);
  const total = data.reduce((sum, d) => sum + d.count, 0);

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04),0_1px_2px_-1px_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          Bugs by Status
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-2">
        {total === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">No bugs found</p>
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={chartData}
                cx="50%"
                cy="50%"
                innerRadius={70}
                outerRadius={110}
                paddingAngle={3}
                dataKey="count"
                nameKey="status"
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.status}
                    fill={STATUS_COLORS[entry.status] ?? "#94a3b8"}
                    stroke="transparent"
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: "#ffffff",
                  border: "none",
                  borderRadius: "8px",
                  boxShadow: "0 4px 12px -2px rgba(0, 0, 0, 0.12)",
                  fontSize: "13px",
                }}
                formatter={(value: unknown, name: unknown) => [
                  String(value ?? ""),
                  STATUS_LABELS[String(name ?? "")] ?? String(name ?? ""),
                ]}
              />
              <Legend
                iconType="circle"
                iconSize={8}
                formatter={(value: string) => (
                  <span className="text-[12px] text-slate-600">
                    {STATUS_LABELS[value] ?? value}
                  </span>
                )}
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
