"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RoadmapEmpty } from "@/components/roadmap/roadmap-empty";
import { RoadmapEpicPopover, type PopoverTarget } from "@/components/roadmap/roadmap-epic-popover";
import { TimelineAxisHeader, TimelineBackdrop } from "@/components/roadmap/roadmap-timeline-axis";
import { TimelineControls } from "@/components/roadmap/roadmap-timeline-controls";
import { TimelineLaneRow } from "@/components/roadmap/roadmap-timeline-lane";
import { TimelineShelf } from "@/components/roadmap/roadmap-timeline-shelf";
import { LANE_W_VAR, MIN_MONTH_PX } from "@/components/roadmap/roadmap-timeline-ui";
import { useRoadmapSchedule } from "@/components/roadmap/use-roadmap-schedule";
import { useRoadmapTimelineDrag } from "@/components/roadmap/use-roadmap-timeline-drag";
import type { RoadmapFilterState } from "@/hooks/use-roadmap-filters";
import type { RoadmapData, RoadmapFilters } from "@/lib/product-roadmap-types";
import { buildRoadmapAxis, type MonthIndex } from "@/lib/roadmap-months";
import { buildRoadmapTimeline, type RoadmapTimeline, type TimelineBar } from "@/lib/roadmap-timeline";
import { effectiveLaneMode, type RoadmapViewState } from "@/lib/roadmap-view-params";
import { cn } from "@/lib/utils";

// Kiểu xem "Dòng thời gian" (mặc định) của tab Roadmap — bức tranh cho quản lý / PO: trục THÁNG hoặc QUÝ, làn theo goal /
// sản phẩm, mỗi epic 1 thanh dày tô theo sức khoẻ, mốc hạn goal + release, kệ "Chưa lên lịch" bên dưới. Khác tab
// Timeline (lưới ngày / tuần chi tiết của team). Kéo chip / thanh → lưu startDate / endDate theo tháng (lạc quan).

/** Thanh hôm nay đặt cách mép trái vùng thời gian ~ 1/4 bề rộng nhìn thấy khi cuộn tới. */
const TODAY_SCROLL_RATIO = 0.25;
const DEFAULT_RAIL_PX = 900;

interface RoadmapTimelineViewProps {
  data: RoadmapData;
  filters: RoadmapFilters;
  state: RoadmapFilterState;
  view: RoadmapViewState;
  setView: (patch: Partial<RoadmapViewState>) => void;
  today: Date;
  toolbar: (summary: readonly string[], extra?: ReactNode) => ReactNode;
  onOpenItem: (id: string) => void;
}

/** Bề rộng thật của 1 phần tử (ResizeObserver) + chính phần tử đó. */
function useMeasuredElement(initial: number) {
  const [width, setWidth] = useState(initial);
  const elRef = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    elRef.current = el;
    if (!el) return;
    observer.current = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.current.observe(el);
  }, []);
  return { ref, elRef, width };
}

function popoverTargets(model: RoadmapTimeline): Map<string, PopoverTarget> {
  const map = new Map<string, PopoverTarget>();
  for (const lane of model.lanes) {
    for (const bar of lane.bars) {
      map.set(bar.card.epic.id, { card: bar.card, schedule: bar.schedule, health: { health: bar.health, reason: bar.reason }, laneTitle: lane.title });
    }
  }
  for (const item of model.shelf) map.set(item.card.epic.id, { card: item.card, schedule: null, health: null, laneTitle: item.laneTitle });
  return map;
}

function summaryOf({ totals: t }: RoadmapTimeline): string[] {
  const parts = [`${t.epics} epic`, `${t.unscheduled} chưa lên lịch`, `${t.doneItems}/${t.items} việc xong`];
  if (t.hiddenDoneEpics > 0) parts.push(`${t.hiddenDoneEpics} epic đã xong đang ẩn`);
  return parts;
}

export function RoadmapTimelineView({ data, filters, state, view, setView, today, toolbar, onOpenItem }: RoadmapTimelineViewProps) {
  const scheduler = useRoadmapSchedule(data.epics);
  const live = useMemo(() => ({ ...data, epics: scheduler.epics }), [data, scheduler.epics]);
  const mode = effectiveLaneMode(view.lanes, data.canViewGoals);
  const axis = useMemo(() => buildRoadmapAxis({ zoom: view.zoom, from: view.from, today }), [view.zoom, view.from, today]);
  const model = useMemo(() => buildRoadmapTimeline({ data: live, filters, mode, axis, today }), [live, filters, mode, axis, today]);
  const targets = useMemo(() => popoverTargets(model), [model]);
  const laneLabel = mode === "goal" ? "Goal" : "Sản phẩm";

  const { schedule, busyId } = scheduler;
  const epicById = useMemo(() => new Map(live.epics.map((e) => [e.id, e])), [live.epics]);
  const onBarCommit = useCallback((bar: TimelineBar, start: MonthIndex, end: MonthIndex) => {
    void schedule({ epic: bar.card.epic, start, end });
  }, [schedule]);
  const onChipDrop = useCallback((epicId: string, month: MonthIndex) => {
    const epic = epicById.get(epicId);
    if (epic) void schedule({ epic, start: month, end: month, hint: "Kéo mép phải của thanh để kéo dài sang các tháng sau." });
  }, [epicById, schedule]);
  const drag = useRoadmapTimelineDrag({ axis, onBarCommit, onChipDrop });

  const [popover, setPopover] = useState<{ epicId: string; anchor: HTMLElement } | null>(null);
  const closePopover = useCallback(() => setPopover(null), []);
  const { consumeDragClick } = drag;
  const openPopover = useCallback((epicId: string, anchor: HTMLElement) => {
    if (consumeDragClick()) return;
    setPopover((prev) => (prev?.epicId === epicId ? null : { epicId, anchor }));
  }, [consumeDragClick]);
  const target = popover ? targets.get(popover.epicId) : undefined;
  const saveFromPopover = (start: MonthIndex | null, end: MonthIndex | null) => {
    const epic = popover ? epicById.get(popover.epicId) : undefined;
    closePopover();
    if (epic) void schedule({ epic, start, end });
  };

  // Màn hẹp: vùng thời gian cuộn ngang trong khung → đưa "hôm nay" vào tầm nhìn khi mở / bấm "Hôm nay" / đổi thu phóng.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rail = useMeasuredElement(DEFAULT_RAIL_PX);
  const [scrollToken, setScrollToken] = useState(0);
  const hasLanes = model.lanes.length > 0;
  useEffect(() => {
    const el = scrollRef.current;
    const railEl = rail.elRef.current;
    if (!el || !railEl || axis.todayAt === null || el.scrollWidth <= el.clientWidth) return;
    const railLeft = railEl.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    const visible = el.clientWidth - railLeft;
    el.scrollTo({ left: Math.max(0, axis.todayAt * railEl.offsetWidth - visible * TODAY_SCROLL_RATIO) });
  }, [scrollToken, axis.zoom, axis.todayAt, hasLanes, rail.elRef]);

  const goToday = () => {
    setView({ from: null });
    setScrollToken((t) => t + 1);
  };

  return (
    <>
      {toolbar(summaryOf(model))}
      {!hasLanes ? (
        <RoadmapEmpty data={data} shown={model.totals.epics} hiddenDone={model.totals.hiddenDoneEpics}
          onShowDone={() => state.setFilter("showDone", true)} onClearFilters={state.clearFilters} />
      ) : (
        <div role="region" aria-label="Dòng thời gian roadmap" data-roadmap-timeline
          className={cn("overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]", LANE_W_VAR)}>
          <TimelineControls axis={axis} laneMode={mode} canViewGoals={data.canViewGoals} atToday={view.from === null}
            onLaneMode={(lanes) => setView({ lanes })} onZoom={(zoom) => setView({ zoom })}
            onShift={(months) => setView({ from: axis.start + months })} onToday={goToday} />
          <div ref={scrollRef} data-rm-scroll className="overflow-x-auto overscroll-x-contain md:max-h-[calc(100dvh-260px)] md:overflow-y-auto">
            <div className="relative" style={{ minWidth: `calc(var(--rm-lane-w) + ${axis.months * MIN_MONTH_PX[axis.zoom]}px)` }}>
              <TimelineAxisHeader axis={axis} milestones={model.milestones} laneLabel={laneLabel} railRef={rail.ref} railWidth={rail.width} />
              <div className="relative">
                <TimelineBackdrop axis={axis} milestones={model.milestones} />
                {model.lanes.map((lane) => (
                  <TimelineLaneRow key={lane.key} lane={lane} axis={axis} drag={drag} busyId={busyId} onOpen={openPopover}
                    onJump={(month) => setView({ from: month - 1 })} />
                ))}
              </div>
            </div>
          </div>
          <TimelineShelf items={model.shelf} drag={drag} busyId={busyId} onOpen={openPopover} />
        </div>
      )}
      {popover && target && (
        <RoadmapEpicPopover key={popover.epicId} target={target} anchor={popover.anchor} axis={axis} busy={busyId !== null}
          showDone={filters.showDone} laneLabel={laneLabel} onClose={closePopover} onOpenItem={onOpenItem}
          onSave={(start, end) => saveFromPopover(start, end)} onClear={() => saveFromPopover(null, null)} />
      )}
    </>
  );
}
