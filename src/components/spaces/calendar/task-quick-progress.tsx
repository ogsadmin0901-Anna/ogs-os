"use client";

import { ListChecks, LoaderCircle } from "lucide-react";
import { WeekProgressControl } from "@/components/calendar/work-week/week-progress-control";
import { taskTimeMetrics } from "@/lib/calendar-task-metrics";
import { checklistPercent } from "@/lib/work-week/progress";
import type { CalendarTaskDetail, CalendarTaskRef } from "@/lib/time-block-types";
import { Checklist, checklistAside, StatusControl } from "./task-detail-sections";
import { MetricsBar, MetricsText } from "./task-metrics-line";
import { useTaskDetail, type TaskProgressUpdate, type TaskStatusChange } from "./use-task-detail";

// Cập nhật NHANH ngay trong popup 1 khối trên lịch (owner: "nhấn vào task cũng có thể cập nhật tiến độ và trạng thái trên đó
// luôn"): trạng thái · checklist (tick được) hoặc % tự cập nhật (việc / subtask không có checklist) · giờ ước lượng / đã làm.
// Chi tiết đầy đủ (khối đã xếp, thời gian subtask…) vẫn ở "Xem chi tiết".

/** % hiện tại: checklist → trung bình % các subtask (Xong = 100); không → % tự cập nhật; không có → theo trạng thái. */
export function detailProgress(detail: CalendarTaskDetail): { percent: number; usesChecklist: boolean } {
  const usesChecklist = detail.ref.kind === "item" && detail.checklist.length > 0;
  if (usesChecklist) return { percent: checklistPercent(detail.checklist) ?? 0, usesChecklist };
  return { percent: detail.progress ?? (detail.status === "DONE" ? 100 : 0), usesChecklist };
}

interface TaskQuickProgressProps {
  task: CalendarTaskRef;
  onChanged: (change: TaskStatusChange) => void;
  /** Đã lưu trạng thái / % → % mới cho khối / chip hạn chót trên lưới. */
  onProgress?: (updates: TaskProgressUpdate[]) => void;
  onOpenFull: () => void;
}

export function TaskQuickProgress({ task, onChanged, onProgress, onOpenFull }: TaskQuickProgressProps) {
  const { detail, loading, error, retry, pendingId, changeStatus, changeProgress } = useTaskDetail(task, onChanged, onProgress);

  if (loading && !detail) {
    return (
      <p className="flex items-center gap-1.5 text-[12px] text-slate-500">
        <LoaderCircle size={13} aria-hidden className="animate-spin" /> Đang tải tiến độ…
      </p>
    );
  }
  if (error || !detail) {
    return (
      <p className="text-[12px] text-red-600">
        {error ?? "Không tải được tiến độ"}{" "}
        <button type="button" onClick={retry} className="font-medium text-blue-700 hover:underline">
          Thử lại
        </button>
      </p>
    );
  }

  const { percent, usesChecklist } = detailProgress(detail);
  const metrics = taskTimeMetrics({ estimateHours: detail.estimate, ...detail.time });
  const busy = pendingId !== null;
  return (
    <div className="space-y-2.5" data-quick-progress>
      <StatusControl
        status={detail.status}
        disabledReason={detail.readOnlyReason}
        pending={pendingId === detail.ref.id}
        busy={busy}
        kind={detail.ref.kind}
        onChange={(status, blockedReason) => void changeStatus({ task: detail.ref, status, blockedReason })}
      />
      {usesChecklist ? (
        <div>
          <p className="mb-1 text-[12px] font-medium text-slate-500">
            Checklist {checklistAside(detail.checklist) ? `· ${checklistAside(detail.checklist)}` : ""}
          </p>
          <Checklist
            items={detail.checklist}
            currentId={null}
            disabledReason={detail.readOnlyReason}
            pendingId={pendingId}
            onToggle={(item, done) => void changeStatus({ task: { kind: "subtask", id: item.id }, status: done ? "DONE" : "TODO" })}
            onProgress={detail.canEdit ? (item, percent) => void changeProgress(percent, { kind: "subtask", id: item.id }) : undefined}
          />
        </div>
      ) : detail.canEdit ? (
        <div>
          <p className="mb-1 text-[12px] font-medium text-slate-500">% đã hoàn thành</p>
          <WeekProgressControl value={percent} label={`% hoàn thành ${detail.title}`} onCommit={(next) => void changeProgress(next)} />
        </div>
      ) : (
        <p className="text-[12px] text-slate-600" title={detail.readOnlyReason ?? undefined}>
          Đã hoàn thành <span className="font-semibold tabular-nums text-slate-800">{percent}%</span> · chỉ xem
        </p>
      )}
      <div className="space-y-1">
        <MetricsText metrics={metrics} className="text-[12px] text-slate-600" />
        <MetricsBar metrics={metrics} />
      </div>
      <button type="button" onClick={onOpenFull} aria-haspopup="dialog" className="inline-flex items-center gap-1 text-[12px] font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50">
        <ListChecks size={13} aria-hidden />
        Xem chi tiết (lịch đã xếp, thời gian subtask…)
      </button>
    </div>
  );
}
