import "server-only";
import { db } from "@/lib/db";
import { AI_STATES } from "@/lib/agent/pipeline";
import { logActivity, readAiState, writeAiState } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";

// Người chuyển việc / subtask sang DONE (dropdown, kéo thẻ, đổi hàng loạt, 100% tiến độ…) khi việc còn nhãn dây chuyền AI (ai:* khác
// ai:xong) → đóng luôn dây chuyền: trạng thái AI = ai:xong + 1 dòng lịch sử "aiState". Agent không nhận lại việc đã Done (không ai
// phải xoá nhãn tay). Lỗi không chặn việc đổi status (chỉ bỏ qua).

export async function closePipelineOnDone(ref: TaskRef, userId: string): Promise<void> {
  await db
    .$transaction(async (tx) => {
      const current = await readAiState(tx, ref);
      if (!current || current === AI_STATES.DONE) return;
      await writeAiState(tx, ref, AI_STATES.DONE);
      await logActivity(tx, ref, userId, "aiState", current, AI_STATES.DONE);
    })
    .catch(() => undefined);
}

/** Subtask theo id (nạp việc cha để dựng ref). */
export async function closeSubtaskPipelineOnDone(subtaskId: string, userId: string): Promise<void> {
  const row = await db.subtask.findUnique({ where: { id: subtaskId }, select: { workItemId: true, workItem: { select: { spaceId: true } } } }).catch(() => null);
  if (!row) return;
  await closePipelineOnDone({ kind: "subtask", id: subtaskId, parentId: row.workItemId, spaceId: row.workItem.spaceId }, userId);
}

/** Nhiều work item cùng lúc (đổi status hàng loạt). */
export async function closePipelinesOnDone(items: readonly { id: string; spaceId: string | null }[], userId: string): Promise<void> {
  for (const it of items) await closePipelineOnDone({ kind: "workItem", id: it.id, spaceId: it.spaceId }, userId);
}
