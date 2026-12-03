"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface BugsByEnvChartProps {
  data: { environment: string; count: number }[];
}

const ENV_COLORS: Record<string, string> = {
  PRODUCTION: "#ef4444",
  BETA: "#f59e0b",
};

export function BugsByEnvChart({ data }: BugsByEnvChartProps) {
  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04),0_1px_2px_-1px_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          Open Bugs by Environment
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-2">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
            <XAxis dataKey="environment" fontSize={12} tickLine={false} axisLine={false} tick={{ fill: '#64748b' }} />
            <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} tick={{ fill: '#64748b' }} />
            <Tooltip
              contentStyle={{
                background: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                boxShadow: '0 4px 12px -2px rgba(0, 0, 0, 0.12)',
                fontSize: '13px',
              }}
            />
            <Bar dataKey="count" radius={[6, 6, 0, 0]}>
              {data.map((entry) => (
                <Cell
                  key={entry.environment}
                  fill={ENV_COLORS[entry.environment] ?? "#94a3b8"}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
