"use client";

import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface FlowEntry {
  date: string;
  created: number;
  resolved: number;
}

export function CumulativeBugFlow({ data }: { data: FlowEntry[] }) {
  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          Cumulative Bug Flow (30 Days)
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-2">
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={data}>
            <defs>
              <linearGradient id="colorCreated" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#ef4444" stopOpacity={0.15} />
                <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="colorResolved" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#22c55e" stopOpacity={0.15} />
                <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
            <XAxis dataKey="date" fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ background: "#fff", border: "none", borderRadius: "8px", boxShadow: "0 4px 12px -2px rgba(0,0,0,0.12)", fontSize: "13px" }} />
            <Legend wrapperStyle={{ fontSize: "12px" }} />
            <Area type="monotone" dataKey="created" stroke="#ef4444" strokeWidth={2} fill="url(#colorCreated)" name="Created (cumulative)" />
            <Area type="monotone" dataKey="resolved" stroke="#22c55e" strokeWidth={2} fill="url(#colorResolved)" name="Resolved (cumulative)" />
          </AreaChart>
        </ResponsiveContainer>
        <p className="mt-2 text-center text-[11px] text-slate-400">
          Gap between lines = unresolved backlog
        </p>
      </CardContent>
    </Card>
  );
}
