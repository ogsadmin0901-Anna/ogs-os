"use client";
import { useTranslations } from "next-intl";

/**
 * Sprint Burndown Chart — shows ideal vs actual remaining points/tasks over sprint duration.
 * Lightweight SVG line chart, no external deps.
 */
interface Point { day: number; remaining: number; ideal: number }

export function SprintBurndown({ sprintName, startDate, endDate, totalPoints, dailyRemaining }: {
  sprintName: string;
  startDate: Date | string;
  endDate: Date | string;
  totalPoints: number;
  dailyRemaining: { date: Date | string; remaining: number }[];
}) {
  const t = useTranslations("components.charts.sprintBurndown");
  const start = new Date(startDate);
  const end = new Date(endDate);
  const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000));

  const points: Point[] = [];
  for (let i = 0; i <= totalDays; i++) {
    const day = i;
    const ideal = totalPoints - (totalPoints / totalDays) * day;
    const dateAtDay = new Date(start.getTime() + day * 86400000);
    const actual = dailyRemaining.find((d) => {
      const dd = new Date(d.date);
      return dd.toDateString() === dateAtDay.toDateString();
    });
    points.push({ day, ideal, remaining: actual?.remaining ?? totalPoints });
  }

  // Chart dims
  const W = 500, H = 200, P = 30;
  const xScale = (d: number) => P + (d / totalDays) * (W - 2 * P);
  const yScale = (v: number) => H - P - (v / Math.max(1, totalPoints)) * (H - 2 * P);

  const idealPath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${xScale(p.day)} ${yScale(p.ideal)}`).join(" ");
  const actualPath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${xScale(p.day)} ${yScale(p.remaining)}`).join(" ");

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[13px] font-bold text-slate-800">{t("sprintBurndown", { sprintName })}</h3>
        <div className="flex items-center gap-3 text-[11px]">
          <div className="flex items-center gap-1"><span className="h-2 w-4 bg-slate-300 rounded" /> {t("ideal")}</div>
          <div className="flex items-center gap-1"><span className="h-2 w-4 bg-blue-500 rounded" /> {t("actual")}</div>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48">
        {/* Grid */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={P} y1={yScale(totalPoints * f)} x2={W - P} y2={yScale(totalPoints * f)}
            stroke="#e2e8f0" strokeDasharray="2 2" />
        ))}
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="#94a3b8" strokeWidth="1" />
        <line x1={P} y1={P} x2={P} y2={H - P} stroke="#94a3b8" strokeWidth="1" />
        {/* Ideal line */}
        <path d={idealPath} stroke="#cbd5e1" strokeWidth="2" strokeDasharray="4 4" fill="none" />
        {/* Actual line */}
        <path d={actualPath} stroke="var(--brand-500)" strokeWidth="2.5" fill="none" />
        {/* Points */}
        {points.filter((_, i) => i % Math.max(1, Math.floor(totalDays / 7)) === 0 || _.day === totalDays).map((p) => (
          <circle key={p.day} cx={xScale(p.day)} cy={yScale(p.remaining)} r="3" fill="var(--brand-500)" />
        ))}
        {/* Y labels */}
        <text x={P - 5} y={yScale(0) + 3} fontSize="10" fill="#64748b" textAnchor="end">0</text>
        <text x={P - 5} y={yScale(totalPoints) + 3} fontSize="10" fill="#64748b" textAnchor="end">{totalPoints}</text>
        {/* X labels */}
        <text x={P} y={H - 8} fontSize="10" fill="#64748b">{t("day")}</text>
        <text x={W - P} y={H - 8} fontSize="10" fill="#64748b" textAnchor="end">{t("dayB", { totalDays })}</text>
      </svg>
    </div>
  );
}
