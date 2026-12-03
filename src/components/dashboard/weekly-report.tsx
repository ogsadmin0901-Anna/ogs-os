import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface WeeklyReportData {
  weekStart: Date;
  bugsCreated: number;
  bugsResolved: number;
  totalOpen: number;
  topProducts: { name: string; count: number }[];
  topResolvers: { name: string; count: number }[];
}

export function WeeklyReport({ data }: { data: WeeklyReportData }) {
  const weekEnd = new Date(data.weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const formatShort = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-3">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          Weekly Report — {formatShort(data.weekStart)} to {formatShort(weekEnd)}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-blue-50/50 p-3 text-center">
            <p className="text-xl font-bold text-blue-700">{data.bugsCreated}</p>
            <p className="text-[10px] font-medium text-blue-500">Created</p>
          </div>
          <div className="rounded-lg bg-green-50/50 p-3 text-center">
            <p className="text-xl font-bold text-green-700">{data.bugsResolved}</p>
            <p className="text-[10px] font-medium text-green-500">Resolved</p>
          </div>
          <div className="rounded-lg bg-amber-50/50 p-3 text-center">
            <p className="text-xl font-bold text-amber-700">{data.totalOpen}</p>
            <p className="text-[10px] font-medium text-amber-500">Open</p>
          </div>
        </div>

        {/* Lists */}
        <div className="grid gap-4 md:grid-cols-2">
          {/* Top Products */}
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Most Bugs — Product</p>
            {data.topProducts.length === 0 ? (
              <p className="text-[12px] text-slate-400">No bugs this week</p>
            ) : (
              <div className="space-y-1.5">
                {data.topProducts.map((item, i) => (
                  <div key={i} className="flex items-center justify-between rounded-md bg-slate-50 px-2.5 py-1.5">
                    <span className="text-[12px] text-slate-700">{item.name}</span>
                    <span className="text-[12px] font-bold text-slate-600">{item.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Top Resolvers */}
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-green-500">Top Resolvers</p>
            {data.topResolvers.length === 0 ? (
              <p className="text-[12px] text-slate-400">—</p>
            ) : (
              <div className="space-y-1.5">
                {data.topResolvers.map((item, i) => (
                  <div key={i} className="flex items-center justify-between rounded-md bg-green-50 px-2.5 py-1.5">
                    <span className="text-[12px] text-green-700">{item.name}</span>
                    <span className="text-[12px] font-bold text-green-600">{item.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      </CardContent>
    </Card>
  );
}
