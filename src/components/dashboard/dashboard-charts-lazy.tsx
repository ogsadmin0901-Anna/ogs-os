"use client";

import dynamic from "next/dynamic";

/**
 * Client wrapper: ssr:false để LOẠI recharts (~250KB) khỏi server render của dashboard.
 * ResponsiveContainer cần client anyway — render trên server chỉ tốn công vô ích.
 * (RSC không cho ssr:false trực tiếp — phải bọc trong client component như file này.)
 */
function ChartSkeleton() {
  return <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />;
}

export const BugsByEnvChart = dynamic(
  () => import("@/components/dashboard/bugs-by-env-chart").then((m) => m.BugsByEnvChart),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const BugsByStatusChart = dynamic(
  () => import("@/components/dashboard/bugs-by-status-chart").then((m) => m.BugsByStatusChart),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const MonthlyBugTrend = dynamic(
  () => import("@/components/dashboard/monthly-bug-trend").then((m) => m.MonthlyBugTrend),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const BugsByPersonChart = dynamic(
  () => import("@/components/dashboard/bugs-by-person-chart").then((m) => m.BugsByPersonChart),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const BugsByProductChart = dynamic(
  () => import("@/components/dashboard/bugs-by-product-chart").then((m) => m.BugsByProductChart),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const DailyTimelineChart = dynamic(
  () => import("@/components/dashboard/daily-timeline-chart").then((m) => m.DailyTimelineChart),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const SeverityHeatmap = dynamic(
  () => import("@/components/dashboard/severity-heatmap").then((m) => m.SeverityHeatmap),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const KpiLeaderboard = dynamic(
  () => import("@/components/dashboard/kpi-leaderboard").then((m) => m.KpiLeaderboard),
  { ssr: false, loading: () => <ChartSkeleton /> },
);

export const CumulativeBugFlow = dynamic(
  () => import("@/components/dashboard/cumulative-bug-flow").then((m) => m.CumulativeBugFlow),
  { ssr: false, loading: () => <ChartSkeleton /> },
);
