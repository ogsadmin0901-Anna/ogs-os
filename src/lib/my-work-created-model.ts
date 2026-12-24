import type { MyWorkScope } from "@/lib/my-work-types";

// Luật "Của tôi" DÙNG CHUNG (OGS-239 — thay luật OGS-235): việc có Người làm là tôi HOẶC Người tạo là tôi, ở MỌI trạng thái. Một hàm cho
// mọi nơi: Việc của tôi (danh sách + số đếm Tất cả / Chưa xong / Hoàn thành), chấm lịch nhỏ, trang Lịch (Tháng / Tuần / Board / Việc) và
// GET /api/v1/tasks?scope=mine — tất cả đi qua planItemBaseWhere / planSubtaskBaseWhere (src/lib/my-work.ts). Việc con (subtask) theo
// Người làm / Người tạo của chính việc con. Phạm vi Team / Toàn công ty giữ luật cũ (người được giao trong phạm vi). Quyền xem vẫn theo
// readableWorkItemWhere (người xem chỉ thấy việc được phép xem). Dòng mình tạo đang giao người khác gắn nhãn "Mình tạo". THUẦN — có test.

/** Người được giao trong phạm vi: danh sách tài khoản, "all" = Toàn công ty (không lọc người). */
export type ScopeAssignees = readonly string[] | "all";

/** Điều kiện "người" (dùng được cho cả WorkItem lẫn Subtask — cùng cột assigneeId / reporterId). */
export type PeopleWhere =
  | Record<string, never>
  | { assigneeId: { in: string[] } }
  | { OR: [{ assigneeId: string }, { reporterId: string }] };

/** Luật "Của tôi": Người làm là tôi HOẶC Người tạo là tôi (mọi trạng thái). */
export function mineWhere(userId: string): PeopleWhere {
  return { OR: [{ assigneeId: userId }, { reporterId: userId }] };
}

/** Điều kiện người của phạm vi đang xem: "Của tôi" → mineWhere; Team / Toàn công ty → người được giao trong phạm vi. */
export function scopePeopleWhere(scope: MyWorkScope, userId: string, assignees: ScopeAssignees): PeopleWhere {
  if (scope === "mine") return mineWhere(userId);
  return assignees === "all" ? {} : { assigneeId: { in: [...assignees] } };
}

/** Dòng việc hiện nhãn "Mình tạo": phạm vi "Của tôi", mình là người tạo, Người làm là người khác. */
export function isCreatedForOthers(
  scope: string,
  viewerId: string,
  row: { reporterId: string | null; assigneeId: string | null | undefined },
): boolean {
  return scope === "mine" && row.reporterId === viewerId && !!row.assigneeId && row.assigneeId !== viewerId;
}
