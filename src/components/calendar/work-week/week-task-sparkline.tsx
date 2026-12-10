import { formatHm } from "@/lib/calendar-task-metrics";
import type { Ymd } from "@/lib/calendar-time";
import type { WeekProgressPoint } from "@/lib/work-week/types";
import { dailySpentMinutes } from "./work-week-format";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Đường tiến độ 7 ngày (T2 → CN) của 1 việc: đường % (đậm) tới hôm nay, phần tương lai nét chấm giữ mức hiện tại,
// vạch "hôm nay", cột mờ = giờ làm trong ngày. SVG thuần (không thư viện biểu đồ).

const DAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
const W = 168;
const H = 44;
const PAD_X = 6;
const TOP = 4;
const BOTTOM = 14; // chừa chỗ nhãn ngày
const PLOT_H = H - TOP - BOTTOM;

const xAt = (i: number) => PAD_X + (i * (W - PAD_X * 2)) / 6;
const yAt = (percent: number) => TOP + PLOT_H - (Math.max(0, Math.min(100, percent)) / 100) * PLOT_H;

function describe(t: Translate, history: readonly WeekProgressPoint[], spent: (number | null)[]): string {
  const parts = history.map((p, i) => {
    const pct = p.percent === null ? "—" : `${p.percent}%`;
    const hours = spent[i] ? t("lam", { value: formatHm(spent[i] ?? 0) }) : "";
    return `${DAY_SHORT[i]} ${pct}${hours}`;
  });
  return t("tienDoTheoNgay", { value: parts.join("; ") });
}

export function WeekTaskSparkline({ history, today }: { history: readonly WeekProgressPoint[]; today: Ymd }) {
  const t = useTranslations("components.calendar.workWeek.weekTaskSparkline");
  const spent = dailySpentMinutes(history);
  const maxSpent = Math.max(0, ...spent.map((m) => m ?? 0));
  const known = history.map((p, i) => ({ i, p })).filter(({ p }) => p.percent !== null && p.date <= today);
  const line = known.map(({ i, p }) => `${xAt(i).toFixed(1)},${yAt(p.percent ?? 0).toFixed(1)}`).join(" ");
  const last = known[known.length - 1];
  const todayIndex = history.findIndex((p) => p.date === today);
  const hasFuture = last !== undefined && last.i < history.length - 1 && history[history.length - 1].date > today;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      role="img"
      aria-label={describe(t, history, spent)}
      className="h-11 w-[168px] shrink-0 overflow-visible"
      data-task-sparkline
    >
      {/* Lưới: 0% và 100% */}
      <line x1={PAD_X} x2={W - PAD_X} y1={yAt(100)} y2={yAt(100)} className="stroke-slate-100" strokeWidth={1} />
      <line x1={PAD_X} x2={W - PAD_X} y1={yAt(0)} y2={yAt(0)} className="stroke-slate-200" strokeWidth={1} />
      {/* Giờ làm trong ngày (cột mờ) */}
      {maxSpent > 0 &&
        spent.map((m, i) =>
          m ? (
            <rect
              key={`b${i}`}
              x={xAt(i) - 4}
              width={8}
              y={yAt(0) - (m / maxSpent) * PLOT_H * 0.6}
              height={(m / maxSpent) * PLOT_H * 0.6}
              rx={1.5}
              className="fill-sky-200/70"
            >
              <title>{t("lam2", { value: DAY_SHORT[i], value2: formatHm(m) })}</title>
            </rect>
          ) : null,
        )}
      {todayIndex >= 0 && (
        <line x1={xAt(todayIndex)} x2={xAt(todayIndex)} y1={TOP - 2} y2={yAt(0)} className="stroke-blue-300" strokeWidth={1} strokeDasharray="2 2" />
      )}
      {hasFuture && last && (
        <line
          x1={xAt(last.i)}
          x2={xAt(history.length - 1)}
          y1={yAt(last.p.percent ?? 0)}
          y2={yAt(last.p.percent ?? 0)}
          className="stroke-slate-300"
          strokeWidth={1.5}
          strokeDasharray="2 3"
        />
      )}
      {known.length > 1 && <polyline points={line} fill="none" className="stroke-blue-600" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />}
      {known.map(({ i, p }) => (
        <circle key={`p${i}`} cx={xAt(i)} cy={yAt(p.percent ?? 0)} r={i === todayIndex ? 2.75 : 1.75} className="fill-blue-600 stroke-white" strokeWidth={1}>
          <title>{`${DAY_SHORT[i]}: ${p.percent}%`}</title>
        </circle>
      ))}
      {DAY_SHORT.map((d, i) => (
        <text
          key={d}
          x={xAt(i)}
          y={H - 2}
          textAnchor="middle"
          className={i === todayIndex ? "fill-blue-700 font-semibold" : "fill-slate-500"}
          style={{ fontSize: 9 }}
        >
          {d}
        </text>
      ))}
    </svg>
  );
}
