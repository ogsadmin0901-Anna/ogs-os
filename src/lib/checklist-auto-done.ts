import { PERCENT_MAX, subtaskPercent } from "@/lib/work-week/progress";
import { isClosedStatus } from "@/lib/work-item-status";

// % nhập tay lên 100 → chính việc tự chuyển Xong (owner 2026-11-03: "process lên 100% tự đổi trạng thái thành done thay vì in progress").
// OGS-239: mọi việc con (checklist) đã 100% KHÔNG còn tự đóng việc cha — checklistCompletesParent chỉ để quyết hỏi "Đóng luôn việc cha?"
// (src/lib/parent-close-model.ts). THUẦN — có test.

export interface ChecklistEntry {
  status: string;
  progress: number | null | undefined;
}

/** Việc cha chưa đóng + có checklist + MỌI subtask 100% (Xong hoặc % tay = 100) → true (đủ điều kiện hỏi đóng việc cha). */
export function checklistCompletesParent(parentStatus: string, subtasks: readonly ChecklistEntry[]): boolean {
  // Việc đã đóng (Xong / Hủy) không hỏi (OGS-35: việc Hủy không bật lại thành Xong).
  if (isClosedStatus(parentStatus) || subtasks.length === 0) return false;
  return subtasks.every((sub) => subtaskPercent(sub.status, sub.progress) === PERCENT_MAX);
}

/** % tay = 100 mà việc chưa Xong → chuyển Xong. */
export function manualPercentCompletes(status: string, percent: number): boolean {
  return status !== "DONE" && percent >= PERCENT_MAX;
}
