import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import { needsHumanRecipient } from "@/lib/agent/needs-human-model";
import type { AiState } from "@/lib/agent/pipeline";
import { ITEM_FACTS_SELECT, needsHumanFactsOf, SUB_FACTS_SELECT } from "@/lib/waiting/waiting-facts";
import { needsHumanNoticeTitle } from "@/lib/waiting/waiting-model";
import { userTaskParts } from "@/lib/work-item-task-code";

// Việc vừa sang "Cần người" (ai:can-nguoi) → 1 thông báo in-app cho người cần xử lý (chọn ở needs-human-model.ts). Gọi SAU khi đổi
// nhãn đã lưu; lỗi chỉ ghi log — không làm hỏng việc đổi trạng thái của bot. Sự kiện đọc từ DB dùng chung với danh sách "Chờ tôi"
// (lib/waiting/waiting-facts.ts) — cùng 1 việc luôn ra cùng 1 người.

/** Việc cần báo: work item, hoặc subtask (`subtaskId`) của work item `workItemId` (link về trang việc cha). */
export interface NeedsHumanTarget {
  workItemId: string;
  subtaskId?: string;
}

/**
 * Người phụ trách (subtask: của subtask, trống thì của việc cha) được báo trước. Subtask: sau đó = PIC dự án (như việc thường) → người tạo subtask → người tạo việc cha → người được giao subtask; tiêu đề ghi
 * "TASK-<cha> › <tên subtask>" (OGS-331 — `code` khoá KEY-n chỉ để ghi log), link trang việc cha. `actorId` null = không loại ai (người vừa duyệt việc PO đề xuất còn nhãn
 * "Cần người" — src/actions/project-plan.ts).
 */
export async function notifyNeedsHuman(target: NeedsHumanTarget, actorId: string | null, code: string, from: AiState | null): Promise<void> {
  try {
    const { workItemId, subtaskId } = target;
    const [item, sub] = await Promise.all([
      db.workItem.findUnique({ where: { id: workItemId }, select: { title: true, taskCode: true, spaceId: true, ...ITEM_FACTS_SELECT } }),
      subtaskId ? db.subtask.findFirst({ where: { id: subtaskId, workItemId }, select: { title: true, ...SUB_FACTS_SELECT } }) : null,
    ]);
    if (!item || (subtaskId && !sub)) return;
    const userId = needsHumanRecipient(needsHumanFactsOf(item, sub, actorId, from));
    if (!userId) return;
    await createNotification({
      userId,
      type: "agent_needs_human",
      title: needsHumanNoticeTitle(userTaskParts(item, sub)),
      message: "Agent dừng lại (việc quá sức Agent Dev hoặc bị kẹt). Xem lý do trong bình luận của bot, xử lý rồi bình luận “làm tiếp” nếu muốn Agent làm tiếp.",
      link: item.spaceId ? `/spaces/${item.spaceId}/work-items/${workItemId}` : null,
    });
  } catch (err) {
    console.error("[agent-needs-human]", code, err);
  }
}
