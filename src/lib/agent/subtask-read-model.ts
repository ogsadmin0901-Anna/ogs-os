import type { AgentRole } from "./pending";
import { isAiState, type AiState } from "./pipeline";
import { isAgentSubtask } from "./task-ref-model";
import { directTaskRole, type DirectComment } from "./direct-work-model";
import { isClosedStatus } from "@/lib/work-item-status";

// Đọc subtask giao thẳng cho bot như 1 task (docs/superpowers/specs/2026-11-17-subtask-agent-task-design.md — Luật nhận). THUẦN — test
// ở subtask-read-model.test.ts. Truy vấn DB (lọc thô: quyền xem việc cha, space / sprint / plan của cha) ở tasks.ts / direct-work.ts /
// questions.ts; luật nhận + trạng thái lọc lại ở đây trên từng dòng.

/** `type` của subtask trong API agent (task thường: tên loại việc — Story / Task / Bug …). */
export const SUBTASK_TYPE_NAME = "Subtask";

/** 1 subtask đã đọc từ DB, đủ để xét Luật nhận. Trạng thái / nhãn của việc cha KHÔNG có ở đây: cha đang ở dây chuyền vẫn nhận subtask. */
export interface SubtaskCandidate {
  assigneeId: string | null;
  status: string;
  /** Cột subtask.aiState (tên nhãn ai:*); giá trị lạ coi như chưa có. */
  aiState: string | null;
  /** Người làm của việc cha. */
  parentAssigneeId: string | null;
}

/** Mã subtask = "<space key của cha>-<subtask.taskNumber>" (dãy số chung với work_item). */
export function subtaskCode(spaceKey: string | null | undefined, taskNumber: number | null): string | null {
  return spaceKey && taskNumber != null ? `${spaceKey}-${taskNumber}` : null;
}

/** Trạng thái AI của subtask từ cột (giá trị lạ → null, như readAiState). */
export function subtaskAiState(raw: string | null | undefined): AiState | null {
  return raw && isAiState(raw) ? raw : null;
}

/**
 * Subtask là việc riêng của người làm nó (bot B): có người làm VÀ việc cha không giao cho chính người đó (cha giao B → checklist của
 * dây chuyền US, không nhận riêng). Dùng khi lọc theo danh sách người (mine) hoặc không lọc người.
 */
export function isOwnSubtask(c: SubtaskCandidate): boolean {
  return c.assigneeId !== null && isAgentSubtask({ subAssigneeId: c.assigneeId, parentAssigneeId: c.parentAssigneeId, botId: c.assigneeId });
}

/** Subtask đang trong dây chuyền AI (listTasks / pendingWork): việc riêng + có trạng thái AI hợp lệ. Không xét status — như work_item có nhãn ai:*. */
export function isPipelineSubtask(c: SubtaskCandidate): boolean {
  return isOwnSubtask(c) && subtaskAiState(c.aiState) !== null;
}

/**
 * Subtask chưa vào dây chuyền của bot `botId` (listUnstartedTasks): Luật nhận với đúng bot đó, chưa có trạng thái AI, chưa DONE
 * (kể cả đã "Đang làm" — người hay kéo trạng thái rồi mới giao bot; sprint của cha / tạo — giao gần đây lọc ở DB).
 */
export function isUnstartedSubtaskFor(c: SubtaskCandidate, botId: string): boolean {
  if (!isAgentSubtask({ subAssigneeId: c.assigneeId, parentAssigneeId: c.parentAssigneeId, botId })) return false;
  if (c.aiState !== null && c.aiState !== "") return false;
  return !isClosedStatus(c.status);
}

/**
 * Subtask giao thẳng đang chờ bot `botId` (vai `role`) làm — cùng luật directTaskRole của task: Luật nhận, không Epic, chưa có trạng
 * thái AI, chưa DONE, bình luận (mới → cũ, của subtask) chưa có kết quả của bot hoặc người nói sau kết quả đó. null = không.
 */
export function directSubtaskRole(
  c: SubtaskCandidate,
  botId: string,
  role: AgentRole | null,
  newestFirstComments: readonly DirectComment[],
): AgentRole | null {
  return directTaskRole({
    role,
    isAssignee: isAgentSubtask({ subAssigneeId: c.assigneeId, parentAssigneeId: c.parentAssigneeId, botId }),
    isEpic: false,
    hasAiLabel: c.aiState !== null && c.aiState !== "",
    isDone: c.status === "DONE",
    comments: newestFirstComments,
  });
}

/** Gộp 2 danh sách đã xếp cũ → mới (createdAt ISO) thành 1, cũ nhất trước, tối đa `limit` dòng. */
export function mergeOldestFirst<T extends { createdAt: string }>(a: readonly T[], b: readonly T[], limit: number): T[] {
  return [...a, ...b].sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0)).slice(0, limit);
}
