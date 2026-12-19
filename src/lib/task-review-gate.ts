import "server-only";
import type { AuthzSession } from "@/lib/permissions";
import { approvalLockErrorOf } from "@/lib/task-approval-server";

// Khoá máy chủ của luồng Trình / duyệt (OGS-153 → OGS-172 duyệt 2 cấp, luật: lib/task-approval-model.ts approvalLockError): việc của
// người đang Chờ duyệt → Hoàn thành chỉ CEO / Quản trị (không phải bot, không phải người làm) hoặc nút Duyệt. Gọi ở MỌI lối đổi trạng thái
// của việc: updateWorkItem (form, Board, panel, Calendar, PATCH /api/v1/tasks, API agent / MCP, tự Xong theo checklist),
// bulkUpdateStatusAction (đổi hàng loạt), đồng bộ trạng thái từ Bug. Việc của Agent AI không khoá. Việc chưa Trình (không ở Chờ duyệt)
// đổi trạng thái như cũ.

export interface TaskReviewLockTarget {
  /** Trạng thái / người làm ĐANG CÓ trong DB (trước bản sửa). */
  fromStatus: string | null | undefined;
  assigneeId: string | null | undefined;
  toStatus: string;
  actor: AuthzSession;
}

/** Lỗi khoá duyệt hoặc null. Chỉ đọc DB khi đúng bước Chờ duyệt → Hoàn thành. */
export async function taskReviewLockErrorOf(target: TaskReviewLockTarget): Promise<string | null> {
  return approvalLockErrorOf(target);
}

/** Bước này có cần ghi dòng duyệt cấp CEO sau khi lưu không (CEO / Quản trị đi đường khác ngoài nút Duyệt). */
export const isDirectApprovalMove = (fromStatus: string | null | undefined, toStatus: string | null | undefined): boolean =>
  fromStatus === "IN_REVIEW" && toStatus === "DONE";
