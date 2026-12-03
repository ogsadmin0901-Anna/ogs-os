"use client";

import { memo, useMemo, type PointerEvent as ReactPointerEvent } from "react";
import { VN_WEEKDAY_LONG, dayOfWeek, formatDayMonth, type Ymd } from "@/lib/calendar-time";
import { layoutDayBlocks } from "@/lib/calendar-layout";
import { GRID_LINES_STYLE, MIN_BLOCK_VISUAL_MINUTES, dayColumnBorder, isWeekend, type BlockPlacement } from "./calendar-constants";
import { CalendarBlock, type BlockDragMode } from "./calendar-block";

interface CalendarDayColumnProps {
  day: Ymd;
  placements: BlockPlacement[];
  /** Sprint đổi từ ngày này → vạch ranh giới tím bên trái. */
  sprintBoundary: boolean;
  onOpenBlock: (blockId: string) => void;
  onBlockDragStart: (e: ReactPointerEvent<HTMLButtonElement>, placement: BlockPlacement, mode: BlockDragMode) => void;
  onColumnPointerDown: (e: ReactPointerEvent<HTMLDivElement>, day: Ymd) => void;
}

/** 1 cột ngày của lưới giờ: nền kẻ giờ + các block (xếp chồng kiểu Google Calendar). */
export const CalendarDayColumn = memo(function CalendarDayColumn({
  day,
  placements,
  sprintBoundary,
  onOpenBlock,
  onBlockDragStart,
  onColumnPointerDown,
}: CalendarDayColumnProps) {
  const slots = useMemo(
    () =>
      layoutDayBlocks(
        placements.map((p) => ({ id: p.block.id, startMin: p.startMin, endMin: p.endMin })),
        { minDurationMinutes: MIN_BLOCK_VISUAL_MINUTES },
      ),
    [placements],
  );

  return (
    <div
      role="group"
      aria-label={`${VN_WEEKDAY_LONG[dayOfWeek(day)]}, ${formatDayMonth(day)}`}
      data-day={day}
      data-day-col=""
      onPointerDown={(e) => onColumnPointerDown(e, day)}
      style={GRID_LINES_STYLE}
      className={`relative min-w-0 flex-1 ${dayColumnBorder(sprintBoundary)} ${isWeekend(day) ? "bg-slate-50/60" : "bg-white"}`}
    >
      {placements.map((placement) => (
        <CalendarBlock
          key={placement.block.id}
          placement={placement}
          slot={slots.get(placement.block.id)}
          onOpen={onOpenBlock}
          onDragStart={onBlockDragStart}
        />
      ))}
    </div>
  );
});
