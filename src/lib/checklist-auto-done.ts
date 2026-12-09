import { PERCENT_MAX, subtaskPercent } from "@/lib/work-week/progress";
import { isClosedStatus } from "@/lib/work-item-status";

// Việc cha (US / task) tự chuyển Xong khi tiến độ lên 100% (owner 2026-11-03: "process lên 100% tự đổi trạng thái thành
// done thay vì in progress"). THUẦN — có test. Chỉ chiều lên Xong: subtask mở lại không kéo việc cha về Đang làm.

export interface ChecklistEntry {
  status: string;
  progress: number | null | undefined;
}

/** Việc cha chưa Xong + có checklist + MỌI subtask 100% (Xong hoặc % tay = 100) → true. */
export function checklistCompletesParent(parentStatus: string, subtasks: readonly ChecklistEntry[]): boolean {
  // Việc đã đóng (Xong / Hủy) không tự chuyển (OGS-35: việc Hủy không bật lại thành Xong).
  if (isClosedStatus(parentStatus) || subtasks.length === 0) return false;
  return subtasks.every((sub) => subtaskPercent(sub.status, sub.progress) === PERCENT_MAX);
}

/** % tay = 100 mà việc chưa Xong → chuyển Xong. */
export function manualPercentCompletes(status: string, percent: number): boolean {
  return status !== "DONE" && percent >= PERCENT_MAX;
}
