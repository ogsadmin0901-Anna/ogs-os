"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertId } from "@/lib/ids";
import { ActionError } from "@/lib/action-error";
import { can } from "@/lib/rbac/can";
import { requirePermission } from "@/lib/rbac/require";
import { CEO_ONLY_PERMISSION, CEO_ROLE_KEYS, ceoOnlyPermissionBlock, ceoOnlyV63RoleBlock, V63_CEO_ROLE } from "@/lib/rbac/role-admin-model";
import { v63RoleKey } from "@/lib/rbac/v63-model";
import { ACCOUNT_MSG } from "@/lib/users/account-status-model";
import * as core from "@/lib/rbac/v63-admin";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isV63RoleEditor } from "@/lib/users/v63-role-editor";
import { V63_ROLE_EDIT_DENIED } from "@/lib/users/v63-role-field-model";

// Server action đổi vai trò V6.3, team, quyền riêng, team (OGS-166) — người làm cần "roles.manage" (cùng quyền gán vai trò ở /roles;
// Admin qua bypass). Mỗi thay đổi ghi audit_log (src/lib/rbac/v63-admin.ts). Màn gán ở trang Users thuộc OGS-168.
// OGS-168 (Anna 19/12): đặt / gỡ vai trò V6.3 CEO và cấp / thu quyền riêng xem lương, cấp lương — CHỈ CEO (Admin cũng bị từ chối);
// không gỡ vai trò CEO của CEO đang hoạt động cuối cùng.
// OGS-219: riêng đổi vai trò V6.3 (setUserV63Role) chỉ Admin hoặc CEO — không dựa vào roles.manage (ô ở hộp sửa người dùng /users).

/** "CEO" (người làm) = người giữ quyền cấp lương (quyền "chỉ gán" — Admin không tự có). */
const isCeoActor = (userId: string) => can(userId, CEO_ONLY_PERMISSION);

function done() {
  revalidatePath("/users");
  revalidatePath("/hr/accounts");
  revalidatePath("/roles");
}

/** Đổi vai trò V6.3 sang / khỏi CEO: chỉ CEO; không gỡ CEO của CEO đang hoạt động cuối cùng. */
async function assertCeoV63Change(actorId: string, targetId: string, next: string | null): Promise<void> {
  const target = await db.user.findUnique({
    where: { id: targetId },
    select: { v63Role: true, accountStatus: true, roleAssignments: { select: { role: { select: { key: true } } } } },
  });
  if (!target || target.v63Role === next) return;
  const blocked = ceoOnlyV63RoleBlock(await isCeoActor(actorId), target.v63Role, next);
  if (blocked) throw new ActionError(blocked);
  if (target.v63Role !== V63_CEO_ROLE || target.accountStatus === "LOCKED") return;
  // Vẫn giữ vai trò CEO cũ (key "ceo") thì gỡ CEO V6.3 vẫn còn là CEO.
  const ceoV63Key = v63RoleKey(V63_CEO_ROLE);
  if (target.roleAssignments.some((a) => CEO_ROLE_KEYS.includes(a.role.key) && a.role.key !== ceoV63Key)) return;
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

export async function setUserV63Role(userId: string, role: string | null) {
  const session = await requireAuth();
  await assertV63RoleEditor(session);
  const targetId = assertId(userId, "Mã user");
  await assertCeoV63Change(session.user.id, targetId, role);
  const result = await core.setV63Role(db, { actorId: session.user.id, userId: targetId, role });
  done();
  return result;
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
  await assertCeoOnlyPermission(session.user.id, permission);
  const result = await core.grantPermission(db, { actorId: session.user.id, userId: assertId(userId, "Mã user"), permission });
  done();
  return result;
}

export async function revokeUserPermission(userId: string, permission: string) {
  const session = await requirePermission("roles.manage");
  await assertCeoOnlyPermission(session.user.id, permission);
  const result = await core.revokePermission(db, { actorId: session.user.id, userId: assertId(userId, "Mã user"), permission });
  done();
  return result;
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
