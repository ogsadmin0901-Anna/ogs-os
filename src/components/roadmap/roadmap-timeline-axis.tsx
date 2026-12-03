"use client";

import type { Ref } from "react";
import { GoalDiamond, LANE_W, ReleaseFlag } from "@/components/roadmap/roadmap-timeline-ui";
import { formatPlanDate } from "@/components/roadmap/roadmap-ui";
import type { AxisColumn, RoadmapAxis } from "@/lib/roadmap-months";
import type { RoadmapMilestone } from "@/lib/roadmap-timeline";
import { cn } from "@/lib/utils";

// Tiêu đề trục của Dòng thời gian (dính trên khi cuộn trong khung): hàng nhóm (quý / năm) · hàng cột (tháng / quý, cột
// hôm nay tô xanh) · thanh "Mốc" (◆ hạn goal, cờ release có tên, vạch hôm nay). Nền lưới phía sau các làn: viền cột,
// cột hôm nay, vạch hôm nay, vạch release mảnh.

const pct = (x: number) => `${x * 100}%`;
const LABEL_CHAR_PX = 6.6;
const LABEL_PAD_PX = 24;
const LABEL_MAX_PX = 156;
const GOAL_MARK_PX = 14;
const LEVEL_GAP_PX = 6;
const RAIL_LEVEL_PX = 20;

const MILESTONE_TITLE: Record<RoadmapMilestone["kind"], string> = { goal: "Hạn goal", release: "Release" };
export const milestoneText = (m: RoadmapMilestone) => `${MILESTONE_TITLE[m.kind]} ${m.label}: ${formatPlanDate(m.date)}`;

/** Ranh giới đậm: đầu quý (xem theo tháng) / đầu năm (xem theo quý). */
const strongEdge = (axis: RoadmapAxis, col: AxisColumn) =>
  axis.zoom === "month" ? (col.start % 12) % 3 === 0 : col.start % 12 === 0;

type RailLevel = 0 | 1 | 2;
const RAIL_LEVELS: readonly RailLevel[] = [0, 1, 2];

interface Placed<T> {
  item: T;
  level: RailLevel;
  /** Nhãn đặt bên trái mốc (sát mép phải trục). */
  flip: boolean;
}

const TODAY_LABEL = "Hôm nay";
type RailItem = RoadmapMilestone | { kind: "today"; key: "today"; at: number; label: string };

const railItemWidth = (m: RailItem) =>
  m.kind === "goal" ? GOAL_MARK_PX : Math.min(LABEL_MAX_PX, LABEL_PAD_PX + m.label.length * LABEL_CHAR_PX);

/** Xếp nhãn trên thanh Mốc thành tối đa 3 tầng để không đè nhau (ước lượng bề rộng chữ). Nhãn "Hôm nay" xếp trước. */
function placeRail(list: readonly RailItem[], width: number): Placed<RailItem>[] {
  const taken: { level: RailLevel; from: number; to: number }[] = [];
  const free = (level: RailLevel, from: number, to: number) =>
    taken.every((t) => t.level !== level || to + LEVEL_GAP_PX <= t.from || from >= t.to + LEVEL_GAP_PX);
  const ordered = [...list.filter((m) => m.kind === "today"), ...list.filter((m) => m.kind !== "today")];
  return ordered.map((item) => {
    const x = item.at * width;
    const w = railItemWidth(item);
    const flip = x + w > width;
    const [from, to] = flip ? [x - w, x] : [x, x + w];
    const level = RAIL_LEVELS.find((l) => free(l, from, to)) ?? 2;
    taken.push({ level, from, to });
    return { item, level, flip };
  });
}

function TodayTag({ placed }: { placed: Placed<RailItem> }) {
  return (
    <span aria-hidden className="absolute rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold leading-[18px] text-white"
      style={{ left: pct(placed.item.at), top: 3 + placed.level * RAIL_LEVEL_PX, transform: placed.flip ? "translateX(-100%)" : "translateX(-1px)" }}>
      {TODAY_LABEL}
    </span>
  );
}

function Milestone({ placed }: { placed: Placed<RoadmapMilestone> }) {
  const { item: m, level, flip } = placed;
  const text = milestoneText(m);
  const isRelease = m.kind === "release";
  return (
    <span data-rm-milestone={m.key} role="img" aria-label={text} title={text}
      className={cn("group absolute flex items-center gap-1", flip && "flex-row-reverse")}
      style={{ left: pct(m.at), top: 4 + level * RAIL_LEVEL_PX, transform: flip ? "translateX(calc(-100% + 6px))" : "translateX(-6px)" }}>
      {isRelease ? (
        <ReleaseFlag className={m.releaseStatus === "RELEASED" ? "text-emerald-600" : "text-violet-600"} />
      ) : (
        <GoalDiamond size={12} className="text-slate-800" />
      )}
      {isRelease && (
        <span className="max-w-[130px] truncate text-[12px] font-semibold text-violet-800">{m.label}</span>
      )}
      {!isRelease && (
        <span className="pointer-events-none absolute left-0 top-full z-40 mt-1 hidden w-max max-w-[240px] rounded-md bg-slate-900 px-2 py-1 text-[12px] font-medium text-white shadow-lg group-hover:block">
          {text}
        </span>
      )}
    </span>
  );
}

interface TimelineAxisHeaderProps {
  axis: RoadmapAxis;
  milestones: readonly RoadmapMilestone[];
  /** Tiêu đề cột làn ("Goal" / "Sản phẩm"). */
  laneLabel: string;
  railRef: Ref<HTMLDivElement>;
  railWidth: number;
}

export function TimelineAxisHeader({ axis, milestones, laneLabel, railRef, railWidth }: TimelineAxisHeaderProps) {
  const rail: RailItem[] = axis.todayAt === null ? [...milestones] : [{ kind: "today", key: "today", at: axis.todayAt, label: TODAY_LABEL }, ...milestones];
  const placed = placeRail(rail, railWidth);
  const levels = Math.max(0, ...placed.map((p) => p.level)) + 1;
  const corner = cn("sticky left-0 z-10 flex shrink-0 border-r border-slate-200 bg-white px-3", LANE_W);
  return (
    <div className="sticky top-0 z-30 bg-white shadow-[0_1px_0_0_rgb(226,232,240)]">
      <div className="flex">
        <div className={cn(corner, "items-end pb-1.5 text-[12px] font-medium text-slate-500")}>{laneLabel}</div>
        <div className="min-w-0 flex-1">
          <div className="flex h-7">
            {axis.groups.map((g) => (
              <div key={g.key} style={{ width: pct(g.months / axis.months) }}
                className="flex min-w-0 items-center border-l border-slate-300 px-2 text-[13px] font-semibold text-slate-800">
                <span className="truncate">{g.label}</span>
              </div>
            ))}
          </div>
          <div className="flex h-8 border-t border-slate-100">
            {axis.columns.map((c) => (
              <div key={c.key} data-rm-col={c.key} data-current={c.current || undefined} title={c.title}
                style={{ width: pct(c.span / axis.months) }}
                className={cn("flex min-w-0 items-center gap-1.5 border-l px-2 text-[12px]", strongEdge(axis, c) ? "border-slate-300" : "border-slate-200",
                  c.current ? "bg-blue-50 font-semibold text-blue-700" : "font-medium text-slate-500")}>
                <span className="shrink-0">{c.label}</span>
                {c.sub && <span className="truncate font-normal text-slate-500">{c.sub}</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex border-t border-slate-200">
        <div className={cn(corner, "items-center text-[12px] font-medium text-slate-500")}>Mốc</div>
        <div ref={railRef} data-rm-rail className="relative min-w-0 flex-1" style={{ height: 10 + levels * RAIL_LEVEL_PX }}>
          {axis.todayAt !== null && (
            <span aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-blue-600" style={{ left: pct(axis.todayAt) }} />
          )}
          {placed.map((p) => (p.item.kind === "today"
            ? <TodayTag key="today" placed={p} />
            : <Milestone key={p.item.key} placed={p as Placed<RoadmapMilestone>} />))}
          {milestones.length === 0 && (
            <span className="absolute inset-y-0 left-2 flex items-center text-[12px] text-slate-500">Không có hạn goal / release trong khoảng này</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Nền lưới sau các làn (không bắt chuột). */
export function TimelineBackdrop({ axis, milestones }: { axis: RoadmapAxis; milestones: readonly RoadmapMilestone[] }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 left-[var(--rm-lane-w)] right-0">
      <div className="flex h-full">
        {axis.columns.map((c) => (
          <div key={c.key} style={{ width: pct(c.span / axis.months) }}
            className={cn("relative h-full border-l", strongEdge(axis, c) ? "border-slate-300" : "border-slate-200/80", c.current && "bg-blue-50/70")}>
            {c.span === 3 && [1, 2].map((i) => (
              <span key={i} className="absolute inset-y-0 border-l border-dotted border-slate-200" style={{ left: pct(i / 3) }} />
            ))}
          </div>
        ))}
      </div>
      {milestones.filter((m) => m.kind === "release").map((m) => (
        <span key={m.key} className="absolute inset-y-0 border-l border-dashed border-violet-300" style={{ left: pct(m.at) }} />
      ))}
      {axis.todayAt !== null && (
        <span className="absolute inset-y-0 z-[1] w-0.5 -translate-x-1/2 bg-blue-600/70" style={{ left: pct(axis.todayAt) }} />
      )}
    </div>
  );
}
