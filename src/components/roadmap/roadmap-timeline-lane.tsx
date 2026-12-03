"use client";

import Link from "next/link";
import { GoalIcon, GoalStatusLozenge } from "@/components/goals/goal-ui";
import { TimelineBarView } from "@/components/roadmap/roadmap-timeline-bar";
import { useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { BAR_H, GoalDiamond, LANE_W, MIN_LANE_H, ROW_H, TRACK_PAD } from "@/components/roadmap/roadmap-timeline-ui";
import { FOCUS_RING, formatPlanDate } from "@/components/roadmap/roadmap-ui";
import type { RoadmapTimelineDrag } from "@/components/roadmap/use-roadmap-timeline-drag";
import { axisFraction, monthLabel, monthLong, monthPosition, type MonthIndex, type RoadmapAxis } from "@/lib/roadmap-months";
import type { TimelineLane } from "@/lib/roadmap-timeline";
import { cn } from "@/lib/utils";

// 1 làn của Dòng thời gian: tiêu đề dính trái (goal: tên + trạng thái + hạn; sản phẩm: tên) và vùng thời gian chứa các
// thanh epic xếp hàng không chồng nhau. Làn goal có vạch nét đứt ở hạn goal. Kéo chip "Chưa lên lịch" vào vùng thời gian
// của làn → ô tháng dưới con trỏ sáng lên. Epic nằm ngoài trục → nút "‹ n epic trước …" / "n epic sau … ›" để nhảy tới.

const OUT_ROW_H = 26;

interface TimelineLaneProps {
  lane: TimelineLane;
  axis: RoadmapAxis;
  drag: RoadmapTimelineDrag;
  busyId: string | null;
  onOpen: (epicId: string, anchor: HTMLElement) => void;
  /** Dời trục để tháng này nằm trong khung. */
  onJump: (month: MonthIndex, edge: "before" | "after") => void;
}

function LaneHeader({ lane }: { lane: TimelineLane }) {
  const goal = lane.goal;
  return (
    <header className={cn("sticky left-0 z-20 flex shrink-0 flex-col gap-1 border-r border-slate-200 bg-white px-3 py-2.5", LANE_W)}>
      <h3 className="flex min-w-0 items-start gap-1.5">
        {goal && <span className="mt-px"><GoalIcon size={15} /></span>}
        <span className={cn("line-clamp-2 text-[13px] font-semibold leading-snug", lane.kind === "no-goal" || lane.kind === "no-product" ? "text-slate-600" : "text-slate-900")}>
          {lane.title}
        </span>
      </h3>
      {goal && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <GoalStatusLozenge status={goal.status} score={goal.score} />
          {goal.endDate && <span className="whitespace-nowrap text-[12px] tabular-nums text-slate-500">Hạn {formatPlanDate(goal.endDate)}</span>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500">
        <span className="tabular-nums">{lane.count} epic</span>
        {lane.unscheduled > 0 && <span className="tabular-nums text-amber-800">{lane.unscheduled} chưa lên lịch</span>}
        {goal && (
          <Link href={`/goals/${goal.id}`} className={cn("rounded-sm font-medium text-blue-700 hover:underline", FOCUS_RING)}>Mở goal</Link>
        )}
      </div>
    </header>
  );
}

function GoalTargetLine({ lane, axis }: { lane: TimelineLane; axis: RoadmapAxis }) {
  const end = lane.goal?.endDate;
  if (!end) return null;
  const at = axisFraction(axis, monthPosition(end));
  if (at < 0 || at > 1) return null;
  const text = `Hạn goal: ${formatPlanDate(end)}`;
  return (
    <span data-rm-goal-line className="pointer-events-none absolute inset-y-0 z-[2] border-l-2 border-dashed border-slate-500/70" style={{ left: `${at * 100}%` }}>
      <span role="img" aria-label={text} title={text} className="absolute -left-[7px] top-0.5 text-slate-800"><GoalDiamond size={12} /></span>
    </span>
  );
}

function DropGhost({ axis, month, rows }: { axis: RoadmapAxis; month: MonthIndex; rows: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute z-30 flex items-center justify-center rounded-lg border-2 border-dashed border-blue-500 bg-blue-50/90 text-[12px] font-semibold text-blue-800"
      style={{ left: `calc(${((month - axis.start) / axis.months) * 100}% + 2px)`, width: `calc(${100 / axis.months}% - 4px)`, top: TRACK_PAD + rows * ROW_H, height: BAR_H }}>
      <span className="truncate px-1">Thả vào {monthLabel(month)}</span>
    </div>
  );
}

const OUT_BTN = cn("absolute bottom-1.5 z-20 inline-flex h-6 items-center rounded-md border border-slate-200 bg-white/95 px-2 text-[12px] font-medium text-slate-700 shadow-sm hover:bg-slate-50", FOCUS_RING);

export function TimelineLaneRow({ lane, axis, drag, busyId, onOpen, onJump }: TimelineLaneProps) {
  // Kéo / kéo dài thanh = sửa lịch epic: theo quyền trên từng epic ("issue.edit", hoặc "issue.edit_own" khi là epic của
  // mình; ngoài space: server tự kiểm).
  const canOn = useSpaceCanOn();
  const hover = drag.hover?.laneKey === lane.key ? drag.hover : null;
  const out = lane.before.count > 0 || lane.after.count > 0;
  const rows = lane.rows + (hover ? 1 : 0);
  const height = Math.max(MIN_LANE_H, TRACK_PAD * 2 + Math.max(1, rows) * ROW_H - (ROW_H - BAR_H) + (out ? OUT_ROW_H : 0));
  const accepting = drag.chipId !== null;
  const beforeMonth = lane.before.nearest;
  const afterMonth = lane.after.nearest;

  return (
    <section data-rm-lane={lane.key} aria-label={lane.title} className="relative flex border-b border-slate-200 last:border-b-0">
      <LaneHeader lane={lane} />
      <div data-rm-track={lane.key} {...drag.trackHandlers(lane.key)} aria-label={`Dòng thời gian — ${lane.title}`} role="group"
        className={cn("relative min-w-0 flex-1", accepting && "bg-blue-50/30")} style={{ height }}>
        <GoalTargetLine lane={lane} axis={axis} />
        {lane.bars.map((bar) => (
          <TimelineBarView key={bar.card.epic.id} bar={bar} axis={axis} busy={busyId === bar.card.epic.id} locked={busyId !== null || !canOn("issue.edit", bar.card.epic)}
            preview={drag.preview?.epicId === bar.card.epic.id ? drag.preview : null}
            onPointerDown={drag.onBarPointerDown} onOpen={onOpen} />
        ))}
        {hover && <DropGhost axis={axis} month={hover.month} rows={lane.rows} />}
        {lane.bars.length === 0 && !hover && (
          <p className="absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-slate-500">
            {lane.unscheduled > 0 ? "Chưa có epic có lịch — kéo từ “Chưa lên lịch” vào một tháng." : "Không có epic trong khoảng này."}
          </p>
        )}
        {beforeMonth !== null && (
          <button type="button" className={cn(OUT_BTN, "left-1.5")} title={`Dời trục tới ${monthLong(beforeMonth)}`}
            onClick={() => onJump(beforeMonth, "before")}>
            ‹ {lane.before.count} epic trước {monthLabel(axis.start)}
          </button>
        )}
        {afterMonth !== null && (
          <button type="button" className={cn(OUT_BTN, "right-1.5")} title={`Dời trục tới ${monthLong(afterMonth)}`}
            onClick={() => onJump(afterMonth, "after")}>
            {lane.after.count} epic sau {monthLabel(axis.start + axis.months - 1)} ›
          </button>
        )}
      </div>
    </section>
  );
}
