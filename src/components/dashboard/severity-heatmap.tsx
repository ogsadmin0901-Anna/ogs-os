import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface HeatmapCell {
  severity: string;
  environment: string;
  count: number;
}

function getColor(count: number): string {
  if (count === 0) return "bg-slate-50 text-slate-400";
  if (count <= 2) return "bg-amber-100 text-amber-800";
  if (count <= 5) return "bg-orange-200 text-orange-900";
  return "bg-red-300 text-red-900";
}

export function SeverityHeatmap({ data }: { data: HeatmapCell[] }) {
  const severities = ["CRITICAL", "MAJOR", "MINOR"];
  const envs = ["PRODUCTION", "BETA"];

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-3">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          Severity × Environment
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full">
            <thead>
              <tr className="bg-slate-50">
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400" />
                {envs.map((env) => (
                  <th key={env} className="px-4 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {env}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {severities.map((sev) => (
                <tr key={sev} className="border-t border-slate-100">
                  <td className="px-4 py-3 text-[12px] font-semibold text-slate-700">{sev}</td>
                  {envs.map((env) => {
                    const cell = data.find((d) => d.severity === sev && d.environment === env);
                    const count = cell?.count ?? 0;
                    return (
                      <td key={env} className="px-4 py-3 text-center">
                        <span className={`inline-flex h-10 w-10 items-center justify-center rounded-lg text-[14px] font-bold ${getColor(count)}`}>
                          {count}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center justify-center gap-3 text-[10px] text-slate-400">
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-slate-50 border border-slate-200" /> 0</span>
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-amber-100" /> 1-2</span>
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-orange-200" /> 3-5</span>
          <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-red-300" /> 6+</span>
        </div>
      </CardContent>
    </Card>
  );
}
