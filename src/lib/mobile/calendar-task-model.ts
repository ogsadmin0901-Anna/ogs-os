// Dạng dữ liệu "Chi tiết việc trên Lịch" cho Ogs OS App — THUẦN (không Prisma), test: calendar-task-model.test.ts.
// Hợp đồng: docs/MOBILE-API.md (app phải khớp).

import { MobileApiError } from "@/lib/mobile/api-error";
import type { MobileChecklistItem, MobileProgress, WorkItemStatus } from "@/lib/mobile/work-item-model";
import { toMobileStatus, toMobileStatusDetail, type MobileStatusDetail } from "@/lib/mobile/status-model";
import type { CalendarTaskDetail } from "@/lib/time-block-types";
import { panelProgress } from "@/lib/work-week/panel-progress";

export const CALENDAR_TASK_GONE = "Việc này không còn tồn tại hoặc bạn không còn quyền xem";

export type MobileCalendarTaskRef = { kind: "item" | "subtask"; id: string };

export type MobileCalendarTask = {
  ref: MobileCalendarTaskRef;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  /** Đủ 6 trạng thái (Cần làm · Đang làm · Chờ duyệt · Xong · Bị chặn · Hủy). */
  statusDetail: MobileStatusDetail;
  deadline: string | null;
  parent: { id: string; key: string | null; title: string } | null;
  workItemId: string;
  space: { id: string; name: string; type: string } | null;
  isDeal: boolean;
  stageName: string | null;
  progress: MobileProgress;
  checklist: MobileChecklistItem[];
  canEdit: boolean;
  readOnlyReason: string | null;
  missingRequiredFields: string[];
};

export type MobileCalendarTaskExtra = Pick<MobileCalendarTask, "space" | "isDeal" | "stageName" | "missingRequiredFields">;

export function parseCalendarTaskRef(kind: string, id: string): MobileCalendarTaskRef {
  if (kind !== "item" && kind !== "subtask") throw new MobileApiError(404, CALENDAR_TASK_GONE);
  return { kind, id };
}

export function toMobileCalendarTask(detail: CalendarTaskDetail, extra: MobileCalendarTaskExtra): MobileCalendarTask {
  return {
    ref: { kind: detail.ref.kind, id: detail.ref.id },
    key: detail.key,
    title: detail.title,
    status: toMobileStatus(detail.status),
    statusDetail: toMobileStatusDetail(detail.status),
    deadline: detail.deadline,
    parent: detail.parent,
    workItemId: detail.workItemId,
    space: extra.space,
    isDeal: extra.isDeal,
    stageName: extra.stageName,
    progress: panelProgress({ kind: detail.ref.kind, status: detail.status, progress: detail.progress, subtasks: detail.checklist }),
    checklist: detail.checklist.map((sub) => ({
      id: sub.id,
      key: sub.key,
      title: sub.title,
      status: toMobileStatus(sub.status),
      statusDetail: toMobileStatusDetail(sub.status),
      percent: panelProgress({ kind: "item", status: sub.status, progress: sub.progress, subtasks: [] }).percent,
      assignee: sub.assignee ? { id: sub.assignee.id, name: sub.assignee.name, avatarUrl: sub.assignee.avatarUrl ?? null } : null,
      canEdit: detail.canEdit,
    })),
    canEdit: detail.canEdit,
    readOnlyReason: detail.readOnlyReason,
    missingRequiredFields: extra.missingRequiredFields,
  };
}
