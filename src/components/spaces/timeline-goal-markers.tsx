"use client";

import type { TimelineGoal } from "@/lib/goal-types";
import { localDayOf } from "@/lib/timeline-goal-focus";
import { pctOf, type TimelineScale } from "@/lib/timeline-scale";

// Vạch dọc xuyên lưới cho goal đang lọc: ngày bắt đầu (mảnh, xám) và NGÀY MỤC TIÊU (đỏ, nét đứt, ở cuối ngày);
// phần sau ngày mục tiêu tô rất nhạt → thấy ngay việc nào nằm "ngoài hạn". 2 vạch trùng 2 đầu thanh ở dòng GOAL
// (timeline-goal-row.tsx) — nhãn "Mục tiêu dd/mm" nằm ở dòng đó, cuối thanh.

interface TimelineGoalMarkersProps {
  goal: TimelineGoal;
  scale: TimelineScale;
  /** Bề rộng cột "Work" (px) — vạch chỉ nằm trong vùng thời gian. */
  leftW: number;
}

export function TimelineGoalMarkers({ goal, scale, leftW }: TimelineGoalMarkersProps) {
  const startDay = localDayOf(goal.startDate);
  const target = localDayOf(goal.endDate);
  const start = startDay ? pctOf(startDay, scale) : null;
  const end = target ? pctOf(new Date(target.getFullYear(), target.getMonth(), target.getDate() + 1), scale) : null;
  const showEnd = end !== null && end < 100;
  return (
    <div aria-hidden className="pointer-events-none absolute bottom-0 top-0" style={{ left: leftW, right: 0 }}>
      <div className="relative h-full">
        {showEnd && <div className="absolute bottom-0 top-0 bg-red-500/[0.04]" style={{ left: `${end}%`, right: 0 }} />}
        {start !== null && start > 0 && (
          <div className="absolute bottom-0 top-0 border-l border-dashed border-slate-400/70" style={{ left: `${start}%` }} />
        )}
        {showEnd && (
          <div data-goal-target={goal.id} className="absolute bottom-0 top-0 border-l-2 border-dashed border-red-500/80" style={{ left: `${end}%` }} />
        )}
      </div>
    </div>
  );
}
