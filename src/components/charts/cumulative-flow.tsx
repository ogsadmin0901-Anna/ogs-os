"use client";
import { useTranslations } from "next-intl";

/**
 * Cumulative Flow Diagram — stacked area showing count of items in each status over time.
 */
export function CumulativeFlow({ data, statuses }: {
  data: { date: Date | string; counts: Record<string, number> }[];
  statuses: { key: string; label: string; color: string }[];
}) {
  const t = useTranslations("components.charts.cumulativeFlow");
  if (data.length < 2) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-center text-[12px] text-slate-400">
        {t("notEnoughDataNeedDays")}
      </div>
    );
  }

  const W = 600, H = 260, P = 40;
  const points = data.map((d) => ({ date: new Date(d.date), counts: d.counts }));
  const totals = points.map((p) => statuses.reduce((sum, s) => sum + (p.counts[s.key] ?? 0), 0));
  const max = Math.max(...totals, 10);

  const xScale = (i: number) => P + (i / Math.max(1, points.length - 1)) * (W - 2 * P);
  const yScale = (v: number) => H - P - (v / max) * (H - 2 * P);

  // Build stacked polygons bottom-up
  const layers: string[] = [];
  for (let sIdx = 0; sIdx < statuses.length; sIdx++) {
    const topY = points.map((p, i) => {
      let acc = 0;
      for (let j = 0; j <= sIdx; j++) acc += p.counts[statuses[j].key] ?? 0;
      return yScale(acc);
    });
    const bottomY = points.map((p, i) => {
      let acc = 0;
      for (let j = 0; j < sIdx; j++) acc += p.counts[statuses[j].key] ?? 0;
      return yScale(acc);
    });
    const topPath = points.map((_, i) => `${i === 0 ? "M" : "L"} ${xScale(i)} ${topY[i]}`).join(" ");
    const bottomPath = points.slice().reverse().map((_, idx) => {
      const i = points.length - 1 - idx;
      return `L ${xScale(i)} ${bottomY[i]}`;
    }).join(" ");
    layers.push(`${topPath} ${bottomPath} Z`);
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[13px] font-bold text-slate-800">{t("cumulativeFlowDiagram")}</h3>
        <div className="flex items-center gap-3 text-[11px] flex-wrap">
          {statuses.map((s) => (
            <div key={s.key} className="flex items-center gap-1">
              <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: s.color }} /> {s.label}
            </div>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-64">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={P} y1={yScale(max * f)} x2={W - P} y2={yScale(max * f)}
            stroke="#e2e8f0" strokeDasharray="2 2" />
        ))}
        {layers.map((path, i) => (
          <path key={i} d={path} fill={statuses[i].color} fillOpacity="0.75" stroke={statuses[i].color} strokeWidth="1" />
        ))}
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="#94a3b8" strokeWidth="1" />
        <line x1={P} y1={P} x2={P} y2={H - P} stroke="#94a3b8" strokeWidth="1" />
        <text x={P - 5} y={yScale(0) + 3} fontSize="10" fill="#64748b" textAnchor="end">0</text>
        <text x={P - 5} y={yScale(max) + 3} fontSize="10" fill="#64748b" textAnchor="end">{max}</text>
      </svg>
    </div>
  );
}
