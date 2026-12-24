import "server-only";
import { db } from "@/lib/db";
import { assertWorkItemAccess, type AuthzSession } from "@/lib/authz";
import { shouldOfferParentClose, type ParentCloseOffer } from "@/lib/parent-close-model";

// OGS-239 — sau khi tick 1 việc con (checklist): có hỏi "Đóng luôn việc cha?" không. KHÔNG đổi gì trong DB — việc cha chỉ đóng khi người
// bấm Có (giao diện gọi updateWorkItem). Luật: src/lib/parent-close-model.ts. Lỗi đọc / kiểm quyền → không hỏi (thao tác tick vẫn thành công).

/** `workItemId` = việc cha của việc con vừa đổi từ `childBefore` sang `childAfter`. null = không hỏi. */
export async function parentCloseOffer(
  session: AuthzSession,
  workItemId: string,
  change: { childBefore: string; childAfter: string },
): Promise<ParentCloseOffer | null> {
  if (change.childAfter !== "DONE" || change.childBefore === "DONE") return null;
  try {
    const parent = await db.workItem.findUnique({
      where: { id: workItemId },
      select: { id: true, title: true, status: true, subtasks: { select: { status: true, progress: true } } },
    });
    if (!parent) return null;
    const base = { ...change, parentStatus: parent.status, subtasks: parent.subtasks };
    // Kiểm quyền sau cùng (tốn truy vấn) — chỉ khi đủ điều kiện còn lại.
    if (!shouldOfferParentClose({ ...base, canEditParent: true })) return null;
    const canEditParent = await assertWorkItemAccess(session, parent.id, "edit").then(
      () => true,
      () => false,
    );
    return shouldOfferParentClose({ ...base, canEditParent }) ? { id: parent.id, title: parent.title } : null;
  } catch (err) {
    console.warn("[parent-close] không kiểm được việc cha", workItemId, err instanceof Error ? err.message : err);
    return null;
  }
}
