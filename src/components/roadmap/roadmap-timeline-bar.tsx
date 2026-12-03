"use client";

import { memo } from "react";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { BAR_H, HEALTH_TONE, HealthIcon, ROW_H, TRACK_PAD } from "@/components/roadmap/roadmap-timeline-ui";
import { FOCUS_RING } from "@/components/roadmap/roadmap-ui";
import type { BarDragMode } from "@/components/roadmap/use-roadmap-timeline-drag";
import { EPIC_HEALTH_LABEL, type TimelineBar } from "@/lib/roadmap-timeline";
import { monthKey, monthRangeLabel, type MonthIndex, type RoadmapAxis } from "@/lib/roadmap-months";
import { cn } from "@/lib/utils";

// 1 epic trên Dòng thời gian: thanh dày bo tròn từ tháng đầu → tháng cuối, tô theo sức khoẻ; nền đậm hơn từ trái =
// phần việc đã xong. Trong thanh: tên, "x/y" việc xong, người phụ trách (ẩn dần khi thanh hẹp). Kéo thân thanh = dời theo
// tháng, kéo mép phải = kéo dài / rút ngắn; bấm (hoặc Enter) = mở tóm tắt epic. Thanh vượt mép trục có dấu ‹ ›.

interface TimelineBarProps {
  bar: TimelineBar;
  axis: RoadmapAxis;
  /** Tháng tạm khi đang kéo (null = theo lịch). */
  preview: { start: MonthIndex; end: MonthIndex } | null;
  busy: boolean;
  /** Đang lưu 1 lần đổi lịch khác → không kéo được. */
  locked: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLElement>, bar: TimelineBar, mode: BarDragMode) => void;
  onOpen: (epicId: string, anchor: HTMLElement) => void;
}

export const TimelineBarView = memo(function TimelineBarView({ bar, axis, preview, busy, locked, onPointerDown, onOpen }: TimelineBarProps) {
  const { card, health } = bar;
  const { epic, progress } = card;
  const start = preview?.start ?? bar.schedule.start;
  const end = preview?.end ?? bar.schedule.end;
  const axisEnd = axis.start + axis.months - 1;
  const visStart = Math.max(start, axis.start);
  const visEnd = Math.min(end, axisEnd);
  const left = ((visStart - axis.start) / axis.months) * 100;
  const width = ((Math.max(visEnd, visStart) - visStart + 1) / axis.months) * 100;
  const clippedStart = start < axis.start;
  const clippedEnd = end > axisEnd;
  const tone = HEALTH_TONE[health];
  const doneRatio = progress.total > 0 ? progress.done / progress.total : 0;
  const range = monthRangeLabel(start, end);
  const label = `${epic.title}. ${range}. ${EPIC_HEALTH_LABEL[health]} — ${bar.reason}`;
  const dragging = preview !== null;

  return (
    <button type="button" data-rm-bar={epic.id} data-start={monthKey(start)} data-end={monthKey(end)} data-health={health}
      aria-label={label} aria-haspopup="dialog" aria-busy={busy} title={`${epic.title} · ${range}`}
      onClick={(e) => onOpen(epic.id, e.currentTarget)}
      onPointerDown={locked ? undefined : (e) => onPointerDown(e, bar, "move")}
      className={cn(
        "@container absolute flex touch-pan-x touch-pan-y select-none items-center overflow-hidden rounded-lg border text-left transition-shadow duration-150 motion-reduce:transition-none",
        tone.base, FOCUS_RING,
        dragging ? "z-20 cursor-grabbing shadow-[0_8px_20px_-6px_rgba(15,23,42,0.35)] ring-2 ring-blue-500"
          : "z-10 shadow-[0_1px_2px_rgba(15,23,42,0.1)] hover:shadow-[0_4px_12px_-4px_rgba(15,23,42,0.3)]",
        !dragging && !locked && "cursor-grab",
        busy && "animate-pulse motion-reduce:animate-none",
      )}
      style={{ left: `calc(${left}% + 2px)`, width: `calc(${width}% - 4px)`, top: TRACK_PAD + bar.row * ROW_H, height: BAR_H }}>
      <span aria-hidden className={cn("absolute inset-y-0 left-0", tone.fill)} style={{ width: `${doneRatio * 100}%` }} />
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", tone.accent)} />
      <span className="relative flex min-w-0 flex-1 items-center gap-1.5 pl-2.5 pr-1.5">
        {clippedStart && <span aria-hidden className="shrink-0 text-[13px] font-bold text-slate-500">‹</span>}
        <span className="hidden @min-[120px]:inline-flex"><HealthIcon health={health} /></span>
        <span className={cn("min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight", tone.title)}>{epic.title}</span>
        {progress.total > 0 && (
          <span className={cn("hidden shrink-0 text-[12px] font-semibold tabular-nums @min-[170px]:inline", tone.count)}>
            {progress.done}/{progress.total}
          </span>
        )}
        <span className="hidden shrink-0 @min-[130px]:inline-flex"><PersonAvatar person={epic.assignee} size={22} /></span>
        {clippedEnd && <span aria-hidden className="shrink-0 text-[13px] font-bold text-slate-500">›</span>}
      </span>
      {!clippedEnd && !locked && (
        <span aria-hidden data-rm-resize title="Kéo để đổi tháng kết thúc"
          onPointerDown={(e) => {
            e.stopPropagation();
            onPointerDown(e, bar, "resize");
          }}
          className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize rounded-r-lg hover:bg-slate-900/10" />
      )}
    </button>
  );
});
