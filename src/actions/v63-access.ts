"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { invalidateCache } from "@/lib/cache";
import { assertId } from "@/lib/ids";
import { ActionError } from "@/lib/action-error";
import { can, isAdminUser } from "@/lib/rbac/can";
import { requirePermission } from "@/lib/rbac/require";
import { CEO_ONLY_PERMISSION, CEO_ROLE_KEYS, ceoOnlyPermissionBlock, ceoOnlyV63RoleBlock, selfUserPermissionBlock, V63_CEO_ROLE } from "@/lib/rbac/role-admin-model";
import { ACCOUNT_MSG } from "@/lib/users/account-status-model";
import * as core from "@/lib/rbac/v63-admin";
import { normalizeV63RoleSelection, v63RolesOfUser } from "@/lib/rbac/v63-model";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isV63RoleEditor } from "@/lib/users/v63-role-editor";
import { V63_ROLE_EDIT_DENIED } from "@/lib/users/v63-role-field-model";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { withDeniedAudit } from "@/lib/audit/denied-guard";

// Server action đổi vai trò V6.3, team, quyền riêng, team (OGS-166) — người làm cần "roles.manage" (cùng quyền gán vai trò ở /roles;
// Admin qua bypass). Mỗi thay đổi ghi audit_log (src/lib/rbac/v63-admin.ts). Màn gán ở trang Users thuộc OGS-168.
// OGS-168 (Anna 19/12): đặt / gỡ vai trò V6.3 CEO và cấp / thu quyền riêng xem lương, cấp lương — CHỈ CEO (Admin cũng bị từ chối);
// không gỡ vai trò CEO của CEO đang hoạt động cuối cùng.
// OGS-219: riêng đổi vai trò V6.3 (setUserV63Roles / setUserV63Role) chỉ Admin hoặc CEO — không dựa vào roles.manage (ô ở hộp sửa người dùng /users).
// OGS-329: 1 tài khoản giữ nhiều vai — lưu cả danh sách; phải chọn ít nhất 1 vai.

/** "CEO" (người làm) = người giữ quyền cấp lương (quyền "chỉ gán" — Admin không tự có). */
const isCeoActor = (userId: string) => can(userId, CEO_ONLY_PERMISSION);

function done() {
  revalidatePath("/users");
  revalidatePath("/hr/accounts");
  revalidatePath("/roles");
}

/**
 * Đổi vai trò V6.3 sang / khỏi CEO: chỉ CEO; không gỡ CEO của CEO đang hoạt động cuối cùng. OGS-329: so theo danh sách vai — thêm hay bớt
 * vai CEO trong danh sách đều tính là đổi CEO.
 */
async function assertCeoV63Change(actorId: string, targetId: string, next: readonly string[]): Promise<void> {
  const target = await db.user.findUnique({
    where: { id: targetId },
    select: { v63Role: true, v63Roles: true, accountStatus: true },
  });
  if (!target) return;
  const current = v63RolesOfUser(target);
  const blocked = ceoOnlyV63RoleBlock(await isCeoActor(actorId), current, next);
  if (blocked) throw new ActionError(blocked);
  const losesCeo = current.includes(V63_CEO_ROLE) && !next.includes(V63_CEO_ROLE);
  if (!losesCeo || target.accountStatus === "LOCKED") return;
  // OGS-226 (bỏ vai cũ): chỉ CEO V6.3 tính là CEO — giữ vai CEO cũ ("ceo") không còn được coi là "vẫn là CEO" khi gỡ CEO V6.3.
  const otherCeos = await db.user.count({
    where: { id: { not: targetId }, accountStatus: { not: "LOCKED" }, roleAssignments: { some: { role: { key: { in: [...CEO_ROLE_KEYS] } } } } },
  });
  if (otherCeos === 0) throw new ActionError(ACCOUNT_MSG.lastCeoRole);
}

/** Quyền riêng xem lương / cấp lương: chỉ CEO cấp / thu (cùng luật ô bảng phân quyền). */
async function assertCeoOnlyPermission(actorId: string, permission: string): Promise<void> {
  const blocked = ceoOnlyPermissionBlock(await isCeoActor(actorId), permission);
  if (blocked) throw new ActionError(blocked);
}

/** OGS-219: đổi vai V6.3 chỉ Admin (loại ADMIN) hoặc CEO (cũ / V6.3) — vai khác, kể cả có "Sửa phân quyền", bị từ chối (403 ở API). */
async function assertV63RoleEditor(session: AuthSession): Promise<void> {
  if (!(await isV63RoleEditor(session.user.id, session.user.role))) throw new ActionError(V63_ROLE_EDIT_DENIED);
}

/**
 * OGS-329: lưu DANH SÁCH vai V6.3 của 1 tài khoản (ô Vai trò chọn nhiều — phần tử đầu = vai chính). Thứ tự kiểm: người làm là Admin / CEO
 * → danh sách hợp lệ, ít nhất 1 vai → luật chỉ-CEO-gán-CEO + CEO cuối cùng → ghi (audit_log giá trị cũ / mới).
 */
export async function setUserV63Roles(userId: string, roles: unknown) {
  // OGS-421: bị từ chối (không phải Admin / CEO, gán / gỡ CEO khi không là CEO) → dòng nhật ký access.denied.
  const session = await requireAuth();
  return withDeniedAudit(session, { entityType: "user", entityId: userId, attempted: AUDIT_ACTIONS.v63RoleSet, detail: { v63Roles: Array.isArray(roles) ? roles : [] } }, async () => {
    await assertV63RoleEditor(session);
    const targetId = assertId(userId, "Mã user");
    const picked = normalizeV63RoleSelection(roles);
    if ("error" in picked) throw new ActionError(picked.error);
    await assertCeoV63Change(session.user.id, targetId, picked.roles);
    const result = await core.setV63Roles(db, { actorId: session.user.id, userId: targetId, roles: picked.roles });
    // OGS-355: gán vai có thể vừa thêm người vào space General → làm mới danh sách thành viên space (cache).
    await invalidateCache("spaceMembers:");
    done();
    return result;
  });
}

/** 1 vai (API cũ PATCH /api/users/:id/v63-role) — đi đúng đường của setUserV63Roles (null / trống → "Chọn ít nhất 1 vai"). */
export async function setUserV63Role(userId: string, role: string | null) {
  return setUserV63Roles(userId, role === null ? [] : [role]);
}

export async function setUserTeam(userId: string, teamId: string | null) {
  const session = await requirePermission("roles.manage");
  const result = await core.setTeam(db, {
    actorId: session.user.id,
    userId: assertId(userId, "Mã user"),
    teamId: teamId === null ? null : assertId(teamId, "Mã team"),
  });
  done();
  return result;
}

export async function grantUserPermission(userId: string, permission: string) {
  const session = await requirePermission("roles.manage");
  return withDeniedAudit(session, { entityType: "user", entityId: userId, attempted: AUDIT_ACTIONS.permissionGrant, detail: { permission } }, async () => {
    const targetId = assertId(userId, "Mã user");
    await assertCeoOnlyPermission(session.user.id, permission);
    // OGS-421: người có roles.manage mà không phải Admin / CEO không tự cấp quyền riêng cho chính mình (chống tự nâng quyền).
    if (targetId === session.user.id) {
      const [actorIsAdmin, actorIsCeo] = await Promise.all([isAdminUser(session.user.id), isCeoActor(session.user.id)]);
      const selfBlocked = selfUserPermissionBlock({ granted: true, isSelf: true, actorIsAdmin, actorIsCeo });
      if (selfBlocked) throw new ActionError(selfBlocked);
    }
    const result = await core.grantPermission(db, { actorId: session.user.id, userId: targetId, permission });
    done();
    return result;
  });
}

export async function revokeUserPermission(userId: string, permission: string) {
  const session = await requirePermission("roles.manage");
  return withDeniedAudit(session, { entityType: "user", entityId: userId, attempted: AUDIT_ACTIONS.permissionRevoke, detail: { permission } }, async () => {
    await assertCeoOnlyPermission(session.user.id, permission);
    const result = await core.revokePermission(db, { actorId: session.user.id, userId: assertId(userId, "Mã user"), permission });
    done();
    return result;
  });
}

export async function createV63Team(name: string, managerId: string | null) {
  const session = await requirePermission("roles.manage");
  const result = await core.createTeam(db, {
    actorId: session.user.id,
    name,
    managerId: managerId === null ? null : assertId(managerId, "Mã user"),
  });
  done();
  return result;
}

export async function archiveV63Team(teamId: string) {
  const session = await requirePermission("roles.manage");
  const result = await core.archiveTeam(db, { actorId: session.user.id, teamId: assertId(teamId, "Mã team") });
  done();
  return result;
}
