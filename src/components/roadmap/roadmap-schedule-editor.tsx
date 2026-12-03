"use client";

import { useMemo, useState } from "react";
import { CustomSelect } from "@/components/custom-select";
import { FOCUS_RING } from "@/components/roadmap/roadmap-ui";
import { monthLabel, type MonthIndex, type RoadmapAxis } from "@/lib/roadmap-months";
import type { EpicSchedule } from "@/lib/roadmap-timeline";
import { cn } from "@/lib/utils";

// Đổi lịch epic bằng menu (thay cho kéo thả: bàn phím, điện thoại): chọn tháng bắt đầu / kết thúc → Lưu; "Bỏ lịch" xoá
// ngày riêng của epic (epic vẫn hiện theo hạn / sprint của việc con nếu có).

/** Số tháng thêm vào 2 đầu danh sách chọn (ngoài trục đang xem). */
const PICK_MARGIN_MONTHS = 12;

const SOURCE_TEXT: Record<EpicSchedule["startFrom"] | EpicSchedule["endFrom"], string | null> = {
  epic: null,
  sprint: "sprint của việc con",
  deadline: "hạn (due date) của epic",
  created: "ngày tạo epic",
  end: "tháng kết thúc",
  start: "tháng bắt đầu",
};

/** "Lịch đang lấy theo sprint của việc con" — null khi epic tự có cả 2 ngày. */
export function scheduleSourceText(s: EpicSchedule): string | null {
  const parts = [...new Set([SOURCE_TEXT[s.startFrom], SOURCE_TEXT[s.endFrom]].filter((x): x is string => !!x))];
  return parts.length ? `Lịch đang lấy theo ${parts.join(" và ")}.` : null;
}

interface ScheduleEditorProps {
  schedule: EpicSchedule | null;
  axis: RoadmapAxis;
  busy: boolean;
  onSave: (start: MonthIndex, end: MonthIndex) => void;
  onClear: () => void;
}

export function RoadmapScheduleEditor({ schedule, axis, busy, onSave, onClear }: ScheduleEditorProps) {
  const [start, setStart] = useState(schedule?.start ?? axis.currentMonth);
  const [end, setEnd] = useState(schedule?.end ?? axis.currentMonth);
  const options = useMemo(() => {
    const lo = Math.min(axis.start, start, schedule?.start ?? start) - PICK_MARGIN_MONTHS;
    const hi = Math.max(axis.start + axis.months - 1, end, schedule?.end ?? end) + PICK_MARGIN_MONTHS;
    return Array.from({ length: hi - lo + 1 }, (_, i) => ({ value: String(lo + i), label: monthLabel(lo + i) }));
  }, [axis.start, axis.months, start, end, schedule?.start, schedule?.end]);
  const changed = !schedule || !schedule.own || start !== schedule.start || end !== schedule.end;

  const pickStart = (v: string) => {
    const m = Number(v);
    setStart(m);
    if (end < m) setEnd(m);
  };
  const pickEnd = (v: string) => {
    const m = Number(v);
    setEnd(m);
    if (m < start) setStart(m);
  };

  return (
    <div role="group" aria-label="Lịch của epic" className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0 space-y-1">
          <span className="block text-[12px] font-medium text-slate-500">Từ tháng</span>
          <CustomSelect size="sm" aria-label="Tháng bắt đầu" value={String(start)} options={options} onChange={pickStart} disabled={busy} />
        </div>
        <div className="min-w-0 space-y-1">
          <span className="block text-[12px] font-medium text-slate-500">Đến tháng</span>
          <CustomSelect size="sm" aria-label="Tháng kết thúc" value={String(end)} options={options} onChange={pickEnd} disabled={busy} />
        </div>
      </div>
      {schedule && !schedule.own && (
        <p className="text-[12px] text-slate-500">Lịch đang lấy tự động — lưu để đặt tháng riêng cho epic.</p>
      )}
      <div className="flex items-center gap-2">
        <button type="button" disabled={busy || !changed} onClick={() => onSave(start, end)}
          className={cn("h-8 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300", FOCUS_RING)}>
          {schedule ? "Lưu lịch" : "Xếp lịch"}
        </button>
        {schedule?.own && (
          <button type="button" disabled={busy} onClick={onClear}
            className={cn("h-8 rounded-md px-2.5 text-[13px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50", FOCUS_RING)}>
            Bỏ lịch
          </button>
        )}
      </div>
    </div>
  );
}
