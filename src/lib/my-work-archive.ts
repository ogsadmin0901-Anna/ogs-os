import "server-only";
import { db } from "@/lib/db";
import { getSpaceMembership, isOwnedBy, isSystemAdmin, type AuthzSession } from "@/lib/authz";
import { decideSpaceAccess, type SpaceActor } from "@/lib/space-decision";
import { isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { finTaskWriteBlocked } from "@/lib/tasks/work-view-model";
import { resolveSpacePermission } from "@/lib/space-permissions";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { showDeleteButton } from "@/lib/my-work-archive-model";

// OGS-270 — phần máy chủ của Lưu trữ / Xoá ở "Việc của tôi": việc người xem đã lưu trữ (bảng work_item_archive, riêng từng người) + cờ hiện
// nút Xoá theo luật màn này (my-work-archive-model.ts). Gọi từ src/lib/my-work.ts (shapeEntries) — số truy vấn cố định theo số space.

/** Id việc / việc con người xem đã lưu trữ (trong danh sách đang tải). */
export async function findArchivedIds(
  userId: string,
  itemIds: readonly string[],
  subtaskIds: readonly string[],
): Promise<{ items: Set<string>; subtasks: Set<string> }> {
  const result = { items: new Set<string>(), subtasks: new Set<string>() };
  if (itemIds.length === 0 && subtaskIds.length === 0) return result;
  const rows = await db.workItemArchive.findMany({
    where: { userId, OR: [{ workItemId: { in: [...itemIds] } }, { subtaskId: { in: [...subtaskIds] } }] },
    select: { workItemId: true, subtaskId: true },
  });
  for (const row of rows) {
    if (row.workItemId) result.items.add(row.workItemId);
    if (row.subtaskId) result.subtasks.add(row.subtaskId);
  }
  return result;
}

/** Quyền xoá / sửa của người xem trong 1 space (Owner = mọi quyền; không là thành viên = không có). */
interface SpaceDeletePerms {
  deleteAny: boolean;
  deleteOwn: boolean;
  editAny: boolean;
  editOwn: boolean;
}

const NO_PERMS: SpaceDeletePerms = { deleteAny: false, deleteOwn: false, editAny: false, editOwn: false };

async function spaceDeletePerms(session: AuthzSession, spaceIds: readonly string[]): Promise<Map<string, SpaceDeletePerms>> {
  const out = new Map<string, SpaceDeletePerms>();
  await Promise.all(
    [...new Set(spaceIds)].map(async (spaceId) => {
      const found = await getSpaceMembership(spaceId, session.user.id);
      // OGS-146: space loại Dự án khi thiếu quyền "Xem Dự án & Công việc" = như không phải thành viên (như workItemDeniedReason).
      const membership = found && !isSpaceTypeBlocked(session.user.blockedSpaceTypes, found.spaceType) ? found : null;
      if (!membership) {
        out.set(spaceId, NO_PERMS);
        return;
      }
      const actor: SpaceActor = { userId: session.user.id, spaceId, isAdmin: false, membership };
      out.set(spaceId, {
        deleteAny: decideSpaceAccess(actor, "issue.delete"),
        deleteOwn: decideSpaceAccess(actor, "issue.delete_own"),
        editAny: decideSpaceAccess(actor, "issue.edit"),
        editOwn: decideSpaceAccess(actor, "issue.edit_own"),
      });
    }),
  );
  return out;
}

export interface DeleteFlagItem {
  id: string;
  spaceId: string;
  reporterId: string | null;
  assigneeId: string | null;
  typeName: string | null;
  area: string | null;
}

export interface DeleteFlagSubtask {
  id: string;
  /** Space của việc cha. */
  spaceId: string;
  reporterId: string | null;
  assigneeId: string | null;
  /** Không gian (area) của việc cha. */
  area: string | null;
}

/** Cờ hiện nút Xoá cho từng việc / việc con (spec OGS-270 mục 8) — id → true khi được hiện. */
export async function findDeleteFlags(
  session: AuthzSession,
  items: readonly DeleteFlagItem[],
  subtasks: readonly DeleteFlagSubtask[],
): Promise<{ items: Set<string>; subtasks: Set<string> }> {
  const result = { items: new Set<string>(), subtasks: new Set<string>() };
  const admin = isSystemAdmin(session);
  const userId = session.user.id;
  const deleteKey = resolveSpacePermission("delete");
  const editKey = resolveSpacePermission("edit");
  const perms = admin ? new Map<string, SpaceDeletePerms>() : await spaceDeletePerms(session, [...items, ...subtasks].map((r) => r.spaceId));
  for (const row of items) {
    const p = perms.get(row.spaceId) ?? NO_PERMS;
    const show = showDeleteButton({
      isAdmin: admin,
      isEpic: row.typeName === EPIC_TYPE_NAME,
      finBlocked: !admin && finTaskWriteBlocked(session.user.workScope, row.area, deleteKey),
      isCreator: row.reporterId === userId,
      canDeleteOthers: p.deleteAny,
      serverAny: p.deleteAny,
      serverOwn: p.deleteOwn,
      isOwn: isOwnedBy(userId, row.reporterId, row.assigneeId),
    });
    if (show) result.items.add(row.id);
  }
  for (const row of subtasks) {
    const p = perms.get(row.spaceId) ?? NO_PERMS;
    const show = showDeleteButton({
      isAdmin: admin,
      isEpic: false,
      finBlocked: !admin && finTaskWriteBlocked(session.user.workScope, row.area, editKey),
      isCreator: row.reporterId === userId,
      canDeleteOthers: p.deleteAny,
      // Xoá việc con = quyền sửa việc cha (authz.ts assertSubtaskAccess).
      serverAny: p.editAny,
      serverOwn: p.editOwn,
      isOwn: isOwnedBy(userId, row.reporterId, row.assigneeId),
    });
    if (show) result.subtasks.add(row.id);
  }
  return result;
}
