import type { WorkItemStatus } from "@prisma/client";
import { isClosedStatus } from "@/lib/work-item-status";

// Nút "Hoàn thành" 1 chạm trên thẻ / chi tiết việc (OGS-136) — luật thuần, dùng chung server (src/actions/complete-task.ts) và
// client (src/components/complete-task/*):
//   - Ai thấy / bấm được: người làm, người phụ trách, Admin hệ thống. Việc giao cho Agent → không có nút (đi dây chuyền agent).
//   - Việc đã gán Người duyệt → nút "Gửi duyệt" (→ Chờ duyệt); không → "Hoàn thành" (→ Xong). Việc con (subtask) luôn "Hoàn thành".
//     OGS-153 / OGS-172: có Người duyệt (reviewerId) hoặc space HR & FIN → "submit" = mở hộp Gửi duyệt / Trình (bắt buộc kết quả —
//     src/components/task-review/submit-review-dialog.tsx), không đổi trạng thái 1 chạm. Người duyệt mốc (approverId) giữ 1 chạm.
//   - Việc đã Xong / Hủy → không hiện nút; việc đang Chờ duyệt → không hiện (chốt bằng khối duyệt 2 cấp).
//   - Còn việc con chưa xong → hỏi xác nhận trước. Hoàn tác = trả đúng trạng thái trước khi bấm (chỉ khi việc còn ở trạng thái nút đặt).

export type CompleteTaskKind = "item" | "subtask";

export interface CompleteTaskRef {
  kind: CompleteTaskKind;
  id: string;
}

/**
 * "complete" = nút Hoàn thành (→ Xong) · "review" = nút Gửi duyệt 1 chạm (→ Chờ duyệt — HR & FIN, Người duyệt mốc) ·
 * "submit" = nút Gửi duyệt mở hộp nhập kết quả (OGS-153).
 */
export type CompleteMode = "complete" | "review" | "submit";

/** Số ref tối đa trong 1 lần hỏi quyền (1 danh sách thẻ). */
export const COMPLETE_ELIGIBILITY_MAX = 300;

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const COMPLETE_TASK_MSG = {
  denied: "Chỉ người làm, người phụ trách hoặc quản trị viên được hoàn thành việc này",
  agentTask: "Việc của Agent đi theo dây chuyền agent — không hoàn thành từ nút này",
  alreadyClosed: "Việc đã đóng (Xong / Hủy) — tải lại trang",
  undoStale: "Việc đã đổi trạng thái khác — không hoàn tác được",
} as const;

export const completeRefKey = (ref: CompleteTaskRef): string => `${ref.kind}:${ref.id}`;

export interface CompleteEligibilityInput {
  viewerId: string;
  isAdmin: boolean;
  /** Người làm của việc / việc con. */
  assigneeId: string | null | undefined;
  /** Người phụ trách (việc con trống → của việc cha). */
  managerId: string | null | undefined;
  agentIds: ReadonlySet<string>;
}

/** Lý do không được bấm nút (câu gốc) hoặc null = được. */
export function completeDeniedReason(input: CompleteEligibilityInput): string | null {
  if (input.assigneeId && input.agentIds.has(input.assigneeId)) return COMPLETE_TASK_MSG.agentTask;
  if (input.isAdmin) return null;
  if (input.assigneeId === input.viewerId || (!!input.managerId && input.managerId === input.viewerId)) return null;
  return COMPLETE_TASK_MSG.denied;
}

/**
 * Kiểu nút theo Người duyệt (việc con không có Người duyệt). OGS-172: việc có Người duyệt hoặc ở space HR & FIN (trình thẳng CEO, không
 * phải chọn Người duyệt) → "submit" (hộp Trình có kết quả). Người duyệt mốc (approverId) → "review" 1 chạm. Còn lại → "complete".
 */
export function completeModeOf(
  kind: CompleteTaskKind,
  people: { reviewerId?: string | null; approverId?: string | null },
  opts: { hrFin?: boolean } = {},
): CompleteMode {
  if (kind !== "item") return "complete";
  if (opts.hrFin || people.reviewerId) return "submit";
  return people.approverId ? "review" : "complete";
}

/** Nút gửi sang Chờ duyệt (1 chạm hoặc mở hộp). */
export const isReviewMode = (mode: CompleteMode): boolean => mode !== "complete";

/** Trạng thái đích của nút. */
export function completeTargetStatus(mode: CompleteMode): "DONE" | "IN_REVIEW" {
  return isReviewMode(mode) ? "IN_REVIEW" : "DONE";
}

/**
 * Nút có hiện ở trạng thái hiện tại không. Việc đang Chờ duyệt → không hiện ở mọi kiểu nút (OGS-172: chốt Hoàn thành bằng nút Duyệt của
 * khối duyệt 2 cấp — máy chủ cũng khoá Chờ duyệt → Hoàn thành).
 */
export function completeButtonVisible(status: WorkItemStatus | string, mode: CompleteMode): boolean {
  void mode;
  return !isClosedStatus(status) && status !== "IN_REVIEW";
}

/** Số việc con chưa xong (chưa Xong / Hủy). */
export function openChildrenCount(statuses: readonly string[]): number {
  return statuses.filter((status) => !isClosedStatus(status)).length;
}

/** Hoàn tác được khi việc còn đúng trạng thái nút vừa đặt và trạng thái cũ khác trạng thái đó. */
export function canUndoComplete(current: string, to: string, from: string): boolean {
  return current === to && from !== to;
}
