// "Việc tham chiếu" của agent: work_item hoặc subtask (subtask giao thẳng cho bot = 1 việc như task). Thuần — không đụng DB,
// test được (task-ref-model.test.ts). Phần đọc / ghi DB ở task-ref.ts.

export type TaskRef =
  | { kind: "workItem"; id: string; spaceId: string | null }
  | { kind: "subtask"; id: string; parentId: string; spaceId: string | null };

/**
 * Luật nhận: subtask là việc riêng của bot khi subtask giao cho bot VÀ việc cha KHÔNG giao cho bot. Việc cha cũng giao bot → subtask
 * là checklist trong dây chuyền của US (syncBotSubtasks), không nhận riêng.
 */
export function isAgentSubtask(f: { subAssigneeId: string | null; parentAssigneeId: string | null; botId: string }): boolean {
  return f.subAssigneeId === f.botId && f.parentAssigneeId !== f.botId;
}

/** Khoá bình luận theo loại việc: bình luận của subtask gắn subtaskId (không gắn việc cha). */
export function commentScope(ref: TaskRef): { workItemId: string } | { subtaskId: string } {
  return ref.kind === "subtask" ? { subtaskId: ref.id } : { workItemId: ref.id };
}

/**
 * Bình luận cho GET /tasks/<mã>: đọc N bình luận MỚI NHẤT (orderBy này + take) rồi trả theo thứ tự cũ → mới (oldestFirst). Đọc cũ nhất
 * trước thì việc quá N bình luận chỉ còn thấy lịch sử cũ — bot không bao giờ thấy "làm tiếp" / góp ý mới của người.
 */
export const NEWEST_COMMENTS_ORDER = [{ createdAt: "desc" }, { id: "desc" }] as const;

export function oldestFirst<T>(newestFirst: readonly T[]): T[] {
  return [...newestFirst].reverse();
}
