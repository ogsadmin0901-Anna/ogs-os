import {
  getBugsByEnvironment,
  getBugsByStatus,
  getMonthlyBugTrend,
  getBugsByPerson,
  getBugsByProduct,
  getDailyBugTimeline,
  getSeverityEnvHeatmap,
  getKpiLeaderboard,
  getCumulativeBugFlow,
} from "@/actions/dashboard";
// Lazy-load chart components (recharts ~250KB) qua client wrapper — ssr:false (xem dashboard-charts-lazy).
import {
  BugsByEnvChart,
  BugsByStatusChart,
  MonthlyBugTrend,
  BugsByPersonChart,
  BugsByProductChart,
  DailyTimelineChart,
  SeverityHeatmap,
  KpiLeaderboard,
  CumulativeBugFlow,
} from "@/components/dashboard/dashboard-charts-lazy";

type DashboardFilters = {
  spaceId?: string;
  sprintId?: string;
  productId?: string;
  dateRange?: string;
};

/**
 * Async server component: gom các query aggregate NẶNG của dashboard chart vào một Suspense
 * boundary riêng. Header + StatsCards (query đếm nhanh) render ngay, charts stream sau.
 */
export async function DashboardCharts({ filters }: { filters: DashboardFilters }) {
  const [
    bugsByEnv,
    bugsByStatus,
    heatmap,
    kpiLeaderboard,
    monthlyTrend,
    cumulativeFlow,
    dailyTimeline,
    bugsByPerson,
    bugsByProduct,
  ] = await Promise.all([
    getBugsByEnvironment(filters),
    getBugsByStatus(filters),
    getSeverityEnvHeatmap(filters),
    getKpiLeaderboard(filters),
    getMonthlyBugTrend(filters),
    getCumulativeBugFlow(filters),
    getDailyBugTimeline(filters),
    getBugsByPerson(filters),
    getBugsByProduct(filters),
  ]);

  return (
    <>
      {/* Bugs by Environment + Bugs by Status */}
      <div className="animate-fade-in grid gap-5 md:grid-cols-2">
        <BugsByEnvChart data={bugsByEnv} />
        <BugsByStatusChart data={bugsByStatus} />
      </div>

      {/* Severity Heatmap + KPI Leaderboard */}
      <div className="animate-fade-in grid gap-5 md:grid-cols-2">
        <SeverityHeatmap data={heatmap} />
        <KpiLeaderboard data={kpiLeaderboard} />
      </div>

      {/* Monthly Bug Trend */}
      <div className="animate-fade-in">
        <MonthlyBugTrend data={monthlyTrend} />
      </div>

      {/* Cumulative Bug Flow */}
      <div className="animate-fade-in">
        <CumulativeBugFlow data={cumulativeFlow} />
      </div>

      {/* Daily Timeline */}
      <div className="animate-fade-in">
        <DailyTimelineChart data={dailyTimeline} />
      </div>

      {/* Bugs by Person + Bugs by Product */}
      <div className="animate-fade-in grid gap-5 md:grid-cols-2">
        <BugsByPersonChart data={bugsByPerson} />
        <BugsByProductChart data={bugsByProduct} />
      </div>
    </>
  );
}

/**
 * Fallback giữ đúng chiều cao của khu vực charts để tránh CLS khi stream xong.
 */
export function DashboardChartsSkeleton() {
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
        <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
        <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
      </div>
      <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
      <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
      <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
      <div className="grid gap-5 md:grid-cols-2">
        <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
        <div className="h-[300px] animate-pulse rounded-xl bg-slate-100" />
      </div>
    </>
  );
}
