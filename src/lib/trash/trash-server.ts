import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isCeoCaller, isId, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { runIncludingDeleted } from "@/lib/soft-delete";
import { restoreBlockReason, TRASH_MSG } from "@/lib/trash/trash-model";

// OGS-374 — cổng quyền của trang Đã xoá + khôi phục (chỉ CEO V6.3 người thật). Server-only, KHÔNG "use server".
// Luật: CEO V6.3 trên phiên (isCeoCaller — loại agent / MCP / bot) VÀ cột User.v63_role = ceo, người thật không có token agent
// (isSystemCeoUser — cùng luật Cài đặt công ty). Admin hệ thống không tự có.

/** Người gọi xem được trang Đã xoá / khôi phục được không (để ẩn / hiện nút — mỗi action vẫn kiểm lại). */
export async function canUseTrash(session: AuthzSession): Promise<boolean> {
  if (!isCeoCaller(session)) return false;
  return isSystemCeoUser(session.user.id);
}

/** Cổng của mọi action đọc / khôi phục mục đã xoá. Không phải CEO → ActionError(TRASH_MSG.ceoOnly). */
export async function assertTrashAccess(session: AuthzSession): Promise<void> {
  if (!(await canUseTrash(session))) throw new ActionError(TRASH_MSG.ceoOnly);
}

// ---------- Mở link của Task / Project đã xoá ----------

export interface DeletedNotice {
  kind: "task" | "project";
  id: string;
  code: string | null;
  title: string;
  spaceName: string | null;
  deletedByName: string | null;
  /** ISO. */
  deletedAt: string;
  /** Task có việc cha (không phải Epic) còn đã xoá → câu báo thay nút Khôi phục. */
  blockedReason: string | null;
}

/**
 * Việc đã xoá mở bằng link: CEO V6.3 → thông tin cho dải "Đã xoá" + nút Khôi phục; người khác / việc không bị xoá / không có → null (trang
 * hiện "không tìm thấy" như cũ).
 */
export async function loadDeletedWorkItemNotice(session: AuthzSession, id: string): Promise<DeletedNotice | null> {
  if (!isId(id) || !(await canUseTrash(session))) return null;
  return runIncludingDeleted(async () => {
    const row = await db.workItem.findFirst({
      where: { AND: [{ id, deletedAt: { not: null } }, readableWorkItemWhere(session)] },
      select: {
        id: true,
        title: true,
        taskCode: true,
        deletedAt: true,
        space: { select: { name: true } },
        deletedBy: { select: { name: true } },
        parent: { select: { deletedAt: true, workItemType: { select: { name: true } } } },
      },
    });
    if (!row) return null;
    const parent = row.parent ? { deleted: row.parent.deletedAt !== null, isEpic: row.parent.workItemType?.name === EPIC_TYPE_NAME } : null;
    return {
      kind: "task" as const,
      id: row.id,
      code: row.taskCode,
      title: row.title,
      spaceName: row.space?.name ?? null,
      deletedByName: row.deletedBy?.name ?? null,
      deletedAt: (row.deletedAt ?? new Date(0)).toISOString(),
      blockedReason: restoreBlockReason({ deleted: true, parent }),
    };
  });
}

/** Như loadDeletedWorkItemNotice cho dự án. */
export async function loadDeletedProjectNotice(session: AuthzSession, id: string): Promise<DeletedNotice | null> {
  if (!isId(id) || !(await canUseTrash(session))) return null;
  return runIncludingDeleted(async () => {
    const row = await db.spaceProject.findFirst({
      where: { id, deletedAt: { not: null } },
      select: { id: true, name: true, projectCode: true, deletedAt: true, space: { select: { name: true } }, deletedBy: { select: { name: true } } },
    });
    if (!row) return null;
    return {
      kind: "project" as const,
      id: row.id,
      code: row.projectCode,
      title: row.name,
      spaceName: row.space.name,
      deletedByName: row.deletedBy?.name ?? null,
      deletedAt: (row.deletedAt ?? new Date(0)).toISOString(),
      blockedReason: null,
    };
  });
}
