"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { TimelineLegend } from "@/components/roadmap/roadmap-timeline-ui";
import { FOCUS_RING, SegmentedSwitch } from "@/components/roadmap/roadmap-ui";
import { ROADMAP_ZOOMS, SHIFT_MONTHS, monthRangeLabel, type RoadmapAxis, type RoadmapZoom } from "@/lib/roadmap-months";
import { ROADMAP_LANE_MODES, type RoadmapLaneMode } from "@/lib/roadmap-view-params";
import { cn } from "@/lib/utils";

// Thanh điều khiển ngay trên trục của Dòng thời gian: nhóm làn (Goal | Sản phẩm), thu phóng (Tháng | Quý), dời trục
// (Trước · Hôm nay · Sau) + khoảng đang xem, chú giải màu. Mọi nút đều có chữ.

const NAV_BTN = cn("inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[12px] font-medium text-slate-700 hover:bg-slate-50", FOCUS_RING);

interface TimelineControlsProps {
  axis: RoadmapAxis;
  laneMode: RoadmapLaneMode;
  canViewGoals: boolean;
  /** Trục đang ở vị trí mặc định (quanh hôm nay). */
  atToday: boolean;
  onLaneMode: (mode: RoadmapLaneMode) => void;
  onZoom: (zoom: RoadmapZoom) => void;
  onShift: (months: number) => void;
  onToday: () => void;
}

export function TimelineControls({ axis, laneMode, canViewGoals, atToday, onLaneMode, onZoom, onShift, onToday }: TimelineControlsProps) {
  const step = SHIFT_MONTHS[axis.zoom];
  const stepText = axis.zoom === "month" ? `${step} tháng` : `${step / 3} quý`;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 px-3 py-2.5">
      {/* Không được xem Goals (OGS-267: chỉ CEO) → chỉ còn làn theo sản phẩm → ẩn công tắc. */}
      {canViewGoals && <SegmentedSwitch label="Nhóm" value={laneMode} options={ROADMAP_LANE_MODES} onChange={onLaneMode} />}
      <SegmentedSwitch label="Thu phóng" value={axis.zoom} options={ROADMAP_ZOOMS} onChange={onZoom} />
      <div role="group" aria-label="Dời khoảng thời gian" className="flex items-center gap-1.5">
        <button type="button" onClick={() => onShift(-step)} className={NAV_BTN} title={`Lùi ${stepText}`}>
          <ChevronLeft size={14} aria-hidden /> Trước
        </button>
        <button type="button" onClick={onToday} aria-pressed={atToday} title="Về khoảng quanh hôm nay"
          className={cn(NAV_BTN, atToday && "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100")}>
          Hôm nay
        </button>
        <button type="button" onClick={() => onShift(step)} className={NAV_BTN} title={`Tới ${stepText}`}>
          Sau <ChevronRight size={14} aria-hidden />
        </button>
        <span className="ml-1 whitespace-nowrap text-[12px] font-medium tabular-nums text-slate-600" aria-live="polite">
          {monthRangeLabel(axis.start, axis.start + axis.months - 1)}
        </span>
      </div>
      <div className="lg:ml-auto"><TimelineLegend /></div>
    </div>
  );
}
