import { Check, CircleAlert, Clock } from "lucide-react";
import { EPIC_HEALTH_LABEL, EPIC_HEALTHS, type EpicHealth } from "@/lib/roadmap-timeline";
import { cn } from "@/lib/utils";

// Token của "Dòng thời gian" Roadmap (không state). Khác Timeline của team (lưới ngày / tuần, thanh mảnh): ở đây trục
// chỉ có THÁNG / QUÝ, mỗi epic là 1 thanh dày 38px tô theo SỨC KHOẺ, nền thanh là phần việc đã xong.

/** Bề rộng cột tiêu đề làn (dính trái) — CSS var dùng chung cho tiêu đề trục, làn, nền lưới. */
export const LANE_W_VAR = "[--rm-lane-w:136px] sm:[--rm-lane-w:240px]";
export const LANE_W = "w-[var(--rm-lane-w)]";
export const BAR_H = 38;
export const ROW_H = 46;
export const TRACK_PAD = 12;
/** Chiều cao tối thiểu 1 làn (đủ cho tiêu đề goal 2 dòng + lozenge). */
export const MIN_LANE_H = 92;
/** Bề rộng tối thiểu 1 tháng (px) theo thu phóng — hẹp hơn thì vùng thời gian cuộn ngang. */
export const MIN_MONTH_PX = { month: 80, quarter: 44 } as const;

export interface HealthTone {
  /** Nền + viền thanh. */
  base: string;
  /** Phần đã xong (từ trái sang). */
  fill: string;
  /** Vạch màu đầu thanh + ô màu chú giải. */
  accent: string;
  title: string;
  count: string;
  /** Lozenge sức khoẻ trong popover. */
  pill: string;
}

export const HEALTH_TONE: Record<EpicHealth, HealthTone> = {
  "on-track": {
    base: "border-blue-300 bg-blue-50", fill: "bg-blue-200/80", accent: "bg-blue-600",
    title: "text-slate-900", count: "text-blue-800", pill: "bg-blue-100 text-blue-800",
  },
  behind: {
    base: "border-amber-300 bg-amber-50", fill: "bg-amber-200/80", accent: "bg-amber-500",
    title: "text-slate-900", count: "text-amber-900", pill: "bg-amber-100 text-amber-900",
  },
  overdue: {
    base: "border-red-300 bg-red-50", fill: "bg-red-200/70", accent: "bg-red-600",
    title: "text-slate-900", count: "text-red-800", pill: "bg-red-100 text-red-800",
  },
  "not-started": {
    base: "border-dashed border-slate-400 bg-white", fill: "bg-slate-100", accent: "bg-slate-400",
    title: "text-slate-800", count: "text-slate-600", pill: "bg-slate-100 text-slate-700",
  },
  done: {
    base: "border-emerald-200 bg-emerald-50/70", fill: "bg-emerald-100", accent: "bg-emerald-600",
    title: "text-slate-600", count: "text-emerald-800", pill: "bg-emerald-100 text-emerald-800",
  },
};

/** Dấu phụ (không chỉ dựa vào màu): xong ✓, quá hạn !, chậm đồng hồ. */
export function HealthIcon({ health, className }: { health: EpicHealth; className?: string }) {
  const props = { size: 13, strokeWidth: 2.4, "aria-hidden": true, className: cn("shrink-0", className) } as const;
  if (health === "done") return <Check {...props} className={cn(props.className, "text-emerald-700")} />;
  if (health === "overdue") return <CircleAlert {...props} className={cn(props.className, "text-red-700")} />;
  if (health === "behind") return <Clock {...props} className={cn(props.className, "text-amber-700")} />;
  return null;
}

export function HealthPill({ health }: { health: EpicHealth }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 text-[11px] font-semibold leading-[18px]", HEALTH_TONE[health].pill)}>
      <HealthIcon health={health} />
      {EPIC_HEALTH_LABEL[health]}
    </span>
  );
}

/** ◆ hạn goal. */
export function GoalDiamond({ size = 11, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden className={cn("shrink-0", className)}>
      <path d="M6 0.6 11.4 6 6 11.4 0.6 6Z" fill="currentColor" stroke="white" strokeWidth="1" />
    </svg>
  );
}

/** Cờ release (cán + lá cờ). */
export function ReleaseFlag({ className }: { className?: string }) {
  return (
    <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden className={cn("shrink-0", className)}>
      <path d="M1.5 1v12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M2 1.4h8.2l-2 2.8 2 2.8H2z" fill="currentColor" />
    </svg>
  );
}

function LegendList({ className }: { className?: string }) {
  return (
    <ul aria-label="Chú giải" className={cn("flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-600", className)}>
      {EPIC_HEALTHS.map((h) => (
        <li key={h} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("h-3 w-5 rounded-[3px] border", HEALTH_TONE[h].base)}>
            <span className={cn("block h-full w-[3px] rounded-l-[2px]", HEALTH_TONE[h].accent)} />
          </span>
          {EPIC_HEALTH_LABEL[h]}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5"><GoalDiamond className="text-slate-800" />Hạn goal</li>
      <li className="inline-flex items-center gap-1.5"><ReleaseFlag className="text-violet-600" />Release</li>
    </ul>
  );
}

/** Chú giải màu thanh + mốc — điện thoại: gập sau nút "Chú giải màu". */
export function TimelineLegend() {
  return (
    <>
      <LegendList className="hidden sm:flex" />
      <details className="group sm:hidden">
        <summary className="cursor-pointer list-none rounded-md text-[12px] font-medium text-blue-700 [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Xem chú giải màu</span>
          <span className="hidden group-open:inline">Ẩn chú giải màu</span>
        </summary>
        <LegendList className="mt-1.5 flex" />
      </details>
    </>
  );
}
