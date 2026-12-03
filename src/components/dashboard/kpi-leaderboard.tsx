"use client";

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface KpiEntry {
  name: string;
  score: number;
  bugs: number;
}

function getBarColor(score: number): string {
  if (score >= 90) return "#22c55e";
  if (score >= 70) return "#f59e0b";
  return "#ef4444";
}

export function KpiLeaderboard({ data }: { data: KpiEntry[] }) {
  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          KPI Leaderboard — This Month
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-2">
        {data.length === 0 ? (
          <div className="flex h-[250px] items-center justify-center text-sm text-slate-400">No data</div>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(250, data.length * 45)}>
            <BarChart data={data} layout="vertical" margin={{ left: 10, right: 30 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
              <XAxis type="number" domain={[0, 100]} fontSize={12} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" fontSize={12} tickLine={false} axisLine={false} width={80} />
              <Tooltip
                contentStyle={{ background: "#fff", border: "none", borderRadius: "8px", boxShadow: "0 4px 12px -2px rgba(0,0,0,0.12)", fontSize: "13px" }}
                formatter={(value: unknown, name: unknown) => [
                  `${value}%`,
                  name === "score" ? "Quality Score" : String(name),
                ]}
              />
              <Bar dataKey="score" radius={[0, 6, 6, 0]} barSize={24}>
                {data.map((entry, i) => (
                  <Cell key={i} fill={getBarColor(entry.score)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
        <div className="mt-2 flex items-center justify-center gap-4 text-[10px] text-slate-400">
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-green-500" /> 90-100</span>
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> 70-89</span>
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500" /> &lt;70</span>
        </div>
      </CardContent>
    </Card>
  );
}
