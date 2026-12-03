import "server-only";
import { db } from "@/lib/db";
import { checklistCompletesParent } from "@/lib/checklist-auto-done";

// Tự chuyển Xong khi tiến độ lên 100% (owner 2026-11-03, src/lib/checklist-auto-done.ts). Đi qua updateWorkItem → giữ lịch
// sử trạng thái, điều kiện Bug liên kết, automation, SLA, thông báo như bấm tay. Không chuyển được (người sửa subtask không
// có quyền sửa việc cha, Bug liên kết thiếu thông tin, việc còn ở Discovery…) → ghi log, giữ nguyên việc cha: thao tác
// vừa làm trên subtask / % vẫn thành công. import động: tránh vòng import với actions/work-items.

/** Chuyển 1 work item sang Xong; true = đã chuyển. */
export async function autoCompleteWorkItem(workItemId: string): Promise<boolean> {
  try {
    const { updateWorkItem } = await import("@/actions/work-items");
    await updateWorkItem(workItemId, { status: "DONE" });
    return true;
  } catch (err) {
    console.warn("[auto-done] không tự chuyển Xong được", workItemId, err instanceof Error ? err.message : err);
    return false;
  }
}

/** Gọi SAU khi subtask đổi trạng thái / % hoặc bị xoá: mọi subtask đã 100% → việc cha sang Xong. */
export async function completeParentIfChecklistDone(workItemId: string): Promise<boolean> {
  const parent = await db.workItem.findUnique({
    where: { id: workItemId },
    select: { status: true, subtasks: { select: { status: true, progress: true } } },
  });
  if (!parent || !checklistCompletesParent(parent.status, parent.subtasks)) return false;
  return autoCompleteWorkItem(workItemId);
}
