// Luật thuần của transitionTask (lib/agent/tasks.ts) dùng chung work item / subtask: nhận việc không đụng hàng (`from` lệch → 409),
// trạng thái việc đi theo bước AI; subtask Xong KHÔNG kéo việc cha Xong (OGS-239 — việc cha để người đóng). THUẦN — có test (subtask-transition-model.test.ts).

import { AI_STATES, type AiState } from "@/lib/agent/pipeline";

/**
 * Trạng thái bot gửi kèm (`from`) lệch trạng thái đang có trong DB (đọc sau khi khoá dòng) → 409: bot khác / người vừa đổi trước.
 * `from` undefined = không kiểm; "" / null = tin là chưa có trạng thái.
 */
export function stateMismatch(from: string | null | undefined, current: AiState | null): boolean {
  return from !== undefined && (from || null) !== current;
}

/** Bước có agent đang làm (không phải ai:moi chờ nhận, Xong, Cần người). */
export function isWorkingState(state: AiState): boolean {
  return state !== AI_STATES.NEW && state !== AI_STATES.DONE && state !== AI_STATES.NEEDS_HUMAN;
}

/**
 * Trạng thái việc sau khi sang bước `to` (như người kéo thẻ): Xong → DONE; bước đang làm → TO DO thành IN PROGRESS. null = giữ nguyên.
 */
export function workStatusAfter(to: AiState, status: string): "DONE" | "IN_PROGRESS" | null {
  if (to === AI_STATES.DONE) return status === "DONE" ? null : "DONE";
  return isWorkingState(to) && status === "TODO" ? "IN_PROGRESS" : null;
}

/**
 * Subtask của bot dưới US mà bot đang chạy dây chuyền (checklist — syncBotSubtasks): bắt đầu code → subtask TO DO sang Đang làm; test
 * đạt (Xong) → subtask chưa xong sang Xong. Bỏ qua subtask đang chạy dây chuyền RIÊNG (aiState có giá trị — subtask giao thẳng cho bot).
 */
export function checklistSync<S extends { id: string; status: string; aiState: string | null }>(
  mine: readonly S[],
  to: AiState,
): { next: "IN_PROGRESS" | "DONE"; subtasks: S[] } | null {
  const next = to === AI_STATES.CODING ? "IN_PROGRESS" : to === AI_STATES.DONE ? "DONE" : null;
  if (!next) return null;
  const subtasks = mine.filter((s) => s.aiState === null && s.status !== "DONE" && (next === "DONE" || s.status === "TODO"));
  return subtasks.length > 0 ? { next, subtasks } : null;
}
