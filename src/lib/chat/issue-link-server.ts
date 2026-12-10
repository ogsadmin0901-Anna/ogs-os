import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { readableWorkItemWhere } from "@/lib/work-item-access";
import { parseIssueCode } from "@/lib/chat/issue-key-model";

// Tra mã việc trong tin chat (OGS-37) → đường dẫn trang việc, theo quyền xem việc hiện có (readableWorkItemWhere — security level +
// thành viên space; ADMIN xem hết). Dùng chung cho action (bấm trong tin) và trang /chat/item/<mã> (mở tab mới).

export type IssueLinkResult = { status: "ok"; href: string } | { status: "forbidden" } | { status: "notFound" };

export async function resolveIssueCode(session: AuthzSession, raw: string): Promise<IssueLinkResult> {
  const ref = parseIssueCode(raw);
  if (!ref) return { status: "notFound" };
  // Mã TASK-#### (cột taskCode, toàn hệ thống); không có thì thử như mã space (space tên "TASK", nếu có).
  let item = ref.kind === "task" ? await db.workItem.findFirst({ where: { taskCode: ref.code }, select: { id: true, spaceId: true } }) : null;
  if (!item) {
    const key = ref.kind === "space" ? ref.key : "TASK";
    item = await db.workItem.findFirst({
      where: { taskNumber: ref.number, space: { key } },
      select: { id: true, spaceId: true },
    });
  }
  if (!item || !item.spaceId) return { status: "notFound" };
  const readable = await db.workItem.count({ where: { AND: [{ id: item.id }, readableWorkItemWhere(session)] } });
  if (readable === 0) return { status: "forbidden" };
  return { status: "ok", href: `/spaces/${item.spaceId}/work-items/${item.id}` };
}
