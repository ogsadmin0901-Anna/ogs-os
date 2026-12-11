"use client";

import Link from "next/link";
import type { GoalStatus } from "@prisma/client";
import { GoalIcon, GoalStatusLozenge } from "@/components/goals/goal-ui";
import { formatGoalScore } from "@/lib/goal-status";
import type { TimelineGoal } from "@/lib/goal-types";
import {
  goalBarSpan,
  goalCountdown,
  goalDurationDays,
  goalRangeText,
  goalTargetDay,
  type GoalBarSpan,
  type GoalCountdown,
  type GoalRangeText,
} from "@/lib/timeline-goal-focus";
import { pctOf, type TimelineScale } from "@/lib/timeline-scale";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Dòng GOAL đầu lưới khi xem theo goal: thanh goal từ ngày bắt đầu → hết ngày mục tiêu (cùng ranh giới ngày với thanh epic),
// màu theo trạng thái goal; nhãn đỏ "Mục tiêu dd/mm" ở cuối thanh, thẳng vạch mục tiêu của TimelineGoalMarkers.

/** Chỗ cần cho nhãn "Mục tiêu dd/mm" (px). Sau vạch mục tiêu không đủ chỗ → nhãn nằm trong đầu phải thanh. */
const TARGET_LABEL_PX = 96;

/** Cùng tông với GoalStatusLozenge: nền nhạt (-100) + sọc trái đậm (-500) + chữ -800. */
const BAR_TONE: Record<GoalStatus, { fill: string; stripe: string; edge: string; text: string }> = {
  PENDING: { fill: "bg-slate-100", stripe: "bg-slate-400", edge: "border-slate-400", text: "text-slate-700" },
  ON_TRACK: { fill: "bg-emerald-100", stripe: "bg-emerald-500", edge: "border-emerald-500", text: "text-emerald-800" },
  AT_RISK: { fill: "bg-amber-100", stripe: "bg-amber-500", edge: "border-amber-500", text: "text-amber-800" },
  OFF_TRACK: { fill: "bg-red-100", stripe: "bg-red-500", edge: "border-red-500", text: "text-red-800" },
  DONE: { fill: "bg-blue-100", stripe: "bg-blue-500", edge: "border-blue-500", text: "text-blue-800" },
  PAUSED: { fill: "bg-violet-100", stripe: "bg-violet-400", edge: "border-violet-400", text: "text-violet-800" },
  CANCELLED: { fill: "bg-slate-100", stripe: "bg-slate-400", edge: "border-slate-400", text: "text-slate-600" },
};

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

interface TimelineGoalRowProps {
  goal: TimelineGoal;
  scale: TimelineScale;
  /** Bề rộng cột "Work" (px). */
  leftW: number;
  /** Bề rộng thật của vùng thời gian (px) — để biết nhãn mục tiêu có đủ chỗ sau vạch không. */
  areaPx: number;
  /** Ngày sớm nhất của kế hoạch — đầu thanh khi goal chưa có ngày bắt đầu. */
  plannedStart: Date | null;
  /** UTC-midnight ngày lịch VN (vnDateOnly()). */
  today: Date;
}

/** Khoảng ngày đã ghép chữ "Đến" / "Từ" theo ngôn ngữ. */
interface RangeLabel {
  full: string;
  short: string;
}

function rangeLabel(t: Translate, range: GoalRangeText): RangeLabel {
  if (range.kind === "until") return { full: t("den", { date: range.full }), short: t("den", { date: range.short }) };
  if (range.kind === "from") return { full: t("tu", { date: range.full }), short: t("tu", { date: range.short }) };
  return { full: range.full, short: range.short };
}

function countdownText(t: Translate, c: GoalCountdown): string {
  if (c.kind === "today") return t("homNayLaNgayMucTieu");
  return c.kind === "late" ? t("daQuaNgay", { days: c.days }) : t("conNgay", { days: c.days });
}

export function TimelineGoalRow({ goal, scale, leftW, areaPx, plannedStart, today }: TimelineGoalRowProps) {
  const t = useTranslations("components.spaces.timelineGoalRow");
  const span = goalBarSpan(goal, plannedStart, today, scale);
  const rawRange = goalRangeText(goal);
  const range = rawRange ? rangeLabel(t, rawRange) : null;
  return (
    <div role="group" aria-label={t("dongGoal")} className="grid border-b border-slate-200" style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
      <div className="sticky left-0 z-30 flex min-w-0 items-center gap-2 border-r border-slate-100 bg-white px-3 py-2">
        <GoalIcon size={15} />
        <Link
          href={`/goals/${goal.id}`}
          title={goal.title}
          className={cn("min-w-0 flex-1 truncate rounded-sm text-[13px] font-semibold text-slate-800 hover:text-blue-600 hover:underline", FOCUS_RING)}
        >
          {goal.title}
        </Link>
        <GoalStatusLozenge status={goal.status} score={goal.score} className="shrink-0" />
      </div>
      <div className="relative min-h-11">
        {span && range ? (
          <GoalBar goal={goal} span={span} range={range} scale={scale} areaPx={areaPx} today={today} />
        ) : (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 whitespace-nowrap text-[12px] text-slate-500">{t("goalChuaCoNgay")}</span>
        )}
      </div>
    </div>
  );
}

interface GoalBarProps {
  goal: TimelineGoal;
  span: GoalBarSpan;
  range: RangeLabel;
  scale: TimelineScale;
  areaPx: number;
  today: Date;
}

function GoalBar({ goal, span, range, scale, areaPx, today }: GoalBarProps) {
  const tlGoalStatus = useTranslations("common.goalStatus");
  const t = useTranslations("components.spaces.timelineGoalRow");
  const left = pctOf(span.start, scale);
  const right = pctOf(span.end, scale);
  const cd = goalCountdown(goal, today);
  const countdown = cd ? { text: countdownText(t, cd), late: cd.late } : null;
  const score = formatGoalScore(goal.score);
  const targetDay = goalTargetDay(goal);
  const target = targetDay ? t("mucTieuNgay", { date: targetDay }) : null;
  const tone = BAR_TONE[goal.status];
  const labelInside = !!target && ((100 - right) / 100) * areaPx < TARGET_LABEL_PX;
  const ariaLabel = [
    `Goal ${goal.title}: ${range.full}`,
    countdown?.text,
    span.openStart && t("goalChuaCoNgayBat"),
    span.openEnd && t("chuaCoNgayMucTieu"),
  ].filter(Boolean).join(", ");
  return (
    <>
      <div
        role="img"
        aria-label={ariaLabel}
        title={goalTooltip(t, tlGoalStatus, goal, span, range, countdown?.text ?? null)}
        className={cn(
          "absolute top-1/2 flex h-7 -translate-y-1/2 items-center overflow-hidden rounded-md",
          span.openStart && "rounded-l-none",
          span.openEnd && "rounded-r-none",
          tone.fill,
          tone.text,
        )}
        // Nhãn mục tiêu nằm trong đầu phải thanh → chừa chỗ, để container query dưới đo đúng phần còn lại.
        style={{ left: `${left}%`, width: `${Math.max(right - left, 0.5)}%`, paddingRight: labelInside ? TARGET_LABEL_PX : undefined }}
      >
        {/* Sọc trái màu trạng thái; goal chưa có ngày bắt đầu / mục tiêu → mép nét đứt. */}
        <span aria-hidden className={cn("absolute inset-y-0 left-0", span.openStart ? cn("border-l-2 border-dashed", tone.edge) : cn("w-[3px]", tone.stripe))} />
        {span.openEnd && <span aria-hidden className={cn("absolute inset-y-0 right-0 border-r-2 border-dashed", tone.edge)} />}
        {/* Hẹp dần: bỏ điểm → bỏ "còn N ngày" → ngày gọn (không năm). */}
        <span className="@container min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1 whitespace-nowrap pl-2.5 pr-2 text-[11px] font-semibold tabular-nums">
            <span className="truncate @min-[130px]:hidden">{range.short}</span>
            <span className="hidden truncate @min-[130px]:inline">{range.full}</span>
            {countdown && (
              <span className={cn("hidden @min-[230px]:inline", countdown.late && "text-red-700")}>· {countdown.text}</span>
            )}
            {score && <span className="hidden font-medium @min-[320px]:inline">{t("diem", { score })}</span>}
          </span>
        </span>
      </div>
      {target && (
        <span
          aria-hidden
          className={cn("pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 whitespace-nowrap", labelInside ? "-translate-x-full pr-1" : "pl-1.5")}
          style={{ left: `${right}%` }}
        >
          <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-red-600 shadow-[0_0_0_1px_rgba(239,68,68,0.35)]">
            {target}
          </span>
        </span>
      )}
    </>
  );
}

/** Tooltip: tên · trạng thái (+ điểm) · PIC · ngày (số ngày) · còn / quá bao nhiêu ngày. */
function goalTooltip(t: Translate, tlGoalStatus: Translate, goal: TimelineGoal, span: GoalBarSpan, range: RangeLabel, countdown: string | null): string {
  const score = formatGoalScore(goal.score);
  const days = goalDurationDays(goal);
  return [
    goal.title,
    `${tlGoalStatus(`${goal.status}.label`)}${score ? t("diem2", { score }) : ""}`,
    `PIC: ${goal.owner?.name ?? t("chuaGan")}`,
    `${range.full}${days ? t("ngay", { days }) : ""}`,
    span.openStart && t("goalChuaCoNgayBat2"),
    span.openEnd && t("chuaCoNgayMucTieu2"),
    countdown && countdown.charAt(0).toUpperCase() + countdown.slice(1),
  ].filter(Boolean).join("\n");
}
