import type { MyWorkEntry } from "@/lib/my-work-types";

// OGS-270 — Lưu trữ / Xoá việc ở màn "Việc của tôi" (/calendar?view=tasks). THUẦN (client + server dùng chung), test:
// my-work-archive-model.test.ts.
//  - Lưu trữ RIÊNG TỪNG NGƯỜI (bảng work_item_archive): việc (work item) hoặc việc con (subtask). Chỉ ẩn trong danh sách của người bấm.
//  - Nút Xoá ở màn này (spec mục 8): người tạo việc, Admin / Owner space, vai có quyền "Xoá việc của người khác" (issue.delete — CEO / Admin).
//    Epic không có nút Xoá (xoá Epic ở trang chi tiết). Máy chủ vẫn kiểm theo luật xoá hiện tại → nút chỉ hiện khi máy chủ cũng cho xoá
//    (không hiện nút bấm vào chắc chắn lỗi): việc = issue.delete hoặc (issue.delete_own + của mình); việc con = quyền sửa việc cha
//    (issue.edit hoặc issue.edit_own + việc con của mình — authz.ts assertSubtaskAccess).

/** Câu báo khi máy chủ không xoá (ngoài "không có quyền" / "không tồn tại" đã có sẵn) — có trong bảng dịch serverErrors. */
export const MY_TASK_DELETE_MSG = {
  inPipeline: "Việc đang chạy trong dây chuyền AI nên chưa xoá được",
  epic: "Epic chỉ xoá được ở trang chi tiết việc",
  failed: "Chưa xoá được việc, vui lòng thử lại",
} as const;

/** Đích lưu trữ / xoá của 1 dòng: việc hay việc con. */
export interface MyTaskTarget {
  kind: "item" | "subtask";
  id: string;
}

export const myTaskTargetOf = (entry: Pick<MyWorkEntry, "kind" | "id">): MyTaskTarget => ({ kind: entry.kind, id: entry.id });

/** Sự kiện để quyết hiện nút Xoá (server đọc từ DB + quyền space). */
export interface DeleteButtonFacts {
  /** Admin hệ thống. */
  isAdmin: boolean;
  isEpic: boolean;
  /** CEO chỉ xem việc Không gian Finance (OGS-201) — máy chủ chặn xoá. */
  finBlocked: boolean;
  /** Người xem là người tạo (reporter) của việc / việc con. */
  isCreator: boolean;
  /** "Xoá việc của người khác" (issue.delete) trong space — Owner space luôn có. */
  canDeleteOthers: boolean;
  /** Máy chủ: quyền "của người khác" của thao tác xoá (việc: issue.delete · việc con: issue.edit). */
  serverAny: boolean;
  /** Máy chủ: quyền "của mình" của thao tác xoá (việc: issue.delete_own · việc con: issue.edit_own). */
  serverOwn: boolean;
  /** Việc / việc con là "của mình" theo máy chủ (tạo / được giao / phụ trách). */
  isOwn: boolean;
}

/** Hiện nút Xoá ở màn Việc của tôi: đúng luật màn này (spec mục 8) VÀ máy chủ cũng cho xoá. */
export function showDeleteButton(f: DeleteButtonFacts): boolean {
  if (f.isEpic || f.finBlocked) return false;
  if (f.isAdmin) return true;
  const screenAllows = f.isCreator || f.canDeleteOthers;
  const serverAllows = f.serverAny || (f.serverOwn && f.isOwn);
  return screenAllows && serverAllows;
}
