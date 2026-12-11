"use client";
import { useTranslations } from "next-intl";

/**
 * Velocity Chart — bar chart showing committed vs completed points per sprint.
 */
export function VelocityChart({ sprints }: {
  sprints: { name: string; committed: number; completed: number }[];
}) {
  const t = useTranslations("components.charts.velocityChart");
  if (sprints.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-center text-[12px] text-slate-400">
        {t("noCompletedSprintsYet")}
      </div>
    );
  }

  const max = Math.max(...sprints.flatMap((s) => [s.committed, s.completed]), 10);
  const avgCompleted = Math.round(sprints.reduce((sum, s) => sum + s.completed, 0) / sprints.length);

  const W = 600, H = 240, P = 40;
  const barWidth = Math.min(60, (W - 2 * P) / sprints.length / 2.5);
  const groupWidth = (W - 2 * P) / sprints.length;

  const yScale = (v: number) => H - P - (v / max) * (H - 2 * P);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[13px] font-bold text-slate-800">{t("velocityAvgPointsSprint", { avgCompleted })}</h3>
        <div className="flex items-center gap-3 text-[11px]">
          <div className="flex items-center gap-1"><span className="h-3 w-3 bg-slate-300 rounded-sm" /> {t("committed")}</div>
          <div className="flex items-center gap-1"><span className="h-3 w-3 bg-blue-500 rounded-sm" /> {t("completed")}</div>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-64">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={P} y1={yScale(max * f)} x2={W - P} y2={yScale(max * f)}
            stroke="#e2e8f0" strokeDasharray="2 2" />
        ))}
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="#94a3b8" strokeWidth="1" />

        {sprints.map((s, i) => {
          const cx = P + groupWidth * (i + 0.5);
          const committedH = ((H - 2 * P) * s.committed) / max;
          const completedH = ((H - 2 * P) * s.completed) / max;
          return (
            <g key={s.name}>
              <rect x={cx - barWidth - 2} y={H - P - committedH} width={barWidth} height={committedH} fill="#cbd5e1" rx="2" />
              <rect x={cx + 2} y={H - P - completedH} width={barWidth} height={completedH} fill="var(--brand-500)" rx="2" />
              <text x={cx} y={H - P + 14} fontSize="9" fill="#64748b" textAnchor="middle">
                {s.name.slice(0, 10)}{s.name.length > 10 ? "…" : ""}
              </text>
              <text x={cx - barWidth / 2 - 2} y={H - P - committedH - 4} fontSize="9" fill="#64748b" textAnchor="middle">{s.committed}</text>
              <text x={cx + barWidth / 2 + 2} y={H - P - completedH - 4} fontSize="9" fill="var(--brand-500)" textAnchor="middle" fontWeight="bold">{s.completed}</text>
            </g>
          );
        })}

        <text x={P - 5} y={yScale(0) + 3} fontSize="10" fill="#64748b" textAnchor="end">0</text>
        <text x={P - 5} y={yScale(max) + 3} fontSize="10" fill="#64748b" textAnchor="end">{max}</text>
      </svg>
    </div>
  );
}
