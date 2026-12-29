import type { Prisma, PrismaClient } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { PERMISSIONS } from "@/lib/rbac/catalog";
import { ensureGeneralSpaceMember } from "@/lib/spaces/general-space";
import {
  AUDIT_ACTION,
  isCatalogPermission,
  isV63Role,
  normalizeTeamName,
  V63_MSG,
  v63RoleSyncPlan,
  type AuditAction,
  type V63Role,
} from "@/lib/rbac/v63-model";

// Hàm máy chủ đổi vai trò V6.3, team, quyền riêng, team (OGS-166) — MỖI thay đổi ghi 1 dòng audit_log (before / after + người làm).
// Nhận `db` (PrismaClient) để dùng được cả ở server (src/actions/v63-access.ts) lẫn script (scripts/create-v63-test-accounts.ts) —
// KHÔNG import "server-only" / db của app. Người gọi tự kiểm quyền người làm; ở đây chỉ kiểm dữ liệu.
// Màn gán ở trang Users thuộc OGS-168.

type Tx = Prisma.TransactionClient;

const CATALOG_KEYS: readonly string[] = PERMISSIONS.map((p) => p.key);

async function audit(
  tx: Tx,
  entry: { actorId: string | null; action: AuditAction; entityType: string; entityId: string; before: unknown; after: unknown },
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

/**
 * Gán / bỏ vai trò V6.3 (null = về người dùng cũ). Đồng bộ phần gán vai trò: chỉ giữ đúng 1 role v63_* (role cũ giữ nguyên). Bot không
 * nhận vai trò V6.3. Không đổi gì → không ghi nhật ký. OGS-355: có vai → thêm vào space General nếu chưa là thành viên.
 */
export async function setV63Role(
  db: PrismaClient,
  input: { actorId: string | null; userId: string; role: V63Role | string | null },
): Promise<{ changed: boolean }> {
  // Chỉ nhận mã chọn được — vai đã bỏ (salesops, OGS-272) không gán mới được.
  const role = input.role !== null && isV63Role(input.role) ? input.role : null;
  if (input.role !== null && !role) throw new ActionError(V63_MSG.invalidRole);
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true, role: true, v63Role: true, roleAssignments: { select: { role: { select: { key: true } } } } },
    });
    if (!user) throw new ActionError(V63_MSG.userNotFound);
    if (user.role === "SYSTEM" && role) throw new ActionError(V63_MSG.botNoRole);
    const plan = v63RoleSyncPlan(
      user.roleAssignments.map((a) => a.role.key),
      role,
    );
    if (plan.remove.length) await tx.userRoleAssignment.deleteMany({ where: { userId: user.id, role: { key: { in: plan.remove } } } });
    for (const key of plan.add) {
      const roleRow = await tx.role.findUnique({ where: { key }, select: { id: true } });
      // Role v63_* do file SQL tạo (OGS-166; OGS-226: prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql) — thiếu =
      // DB chưa chạy file đó → báo rõ, không ghi gì (transaction quay lui).
      if (!roleRow) throw new ActionError(V63_MSG.roleNotReady);
      await tx.userRoleAssignment.create({ data: { userId: user.id, roleId: roleRow.id, assignedById: input.actorId } });
    }
    // OGS-355: có vai V6.3 → tự là thành viên space General (đã là thành viên thì giữ nguyên). Gỡ vai không xoá khỏi General.
    if (role) await ensureGeneralSpaceMember(tx, user.id);
    if (user.v63Role === role) return { changed: plan.remove.length + plan.add.length > 0 };
    try {
      await tx.user.update({ where: { id: user.id }, data: { v63Role: role } });
    } catch (err) {
      // Luật kiểm cột (user_v63_role_chk) chưa nhận mã mới — file SQL OGS-226 chưa chạy dù role đã có (vd seed tạo role trước) → báo rõ.
      if (String(err).includes("user_v63_role_chk")) throw new ActionError(V63_MSG.roleNotReady);
      throw err;
    }
    await audit(tx, {
      actorId: input.actorId,
      action: AUDIT_ACTION.setV63Role,
      entityType: "user",
      entityId: user.id,
      before: { v63Role: user.v63Role },
      after: { v63Role: role },
    });
    return { changed: true };
  });
}

/** Gắn / bỏ team (null = không team). Team phải còn hoạt động (chưa lưu trữ). */
export async function setTeam(
  db: PrismaClient,
  input: { actorId: string | null; userId: string; teamId: string | null },
): Promise<{ changed: boolean }> {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true, teamId: true } });
    if (!user) throw new ActionError(V63_MSG.userNotFound);
    if (input.teamId) {
      const team = await tx.team.findFirst({ where: { id: input.teamId, archivedAt: null }, select: { id: true } });
      if (!team) throw new ActionError(V63_MSG.teamNotFound);
    }
    if (user.teamId === input.teamId) return { changed: false };
    await tx.user.update({ where: { id: user.id }, data: { teamId: input.teamId } });
    await audit(tx, {
      actorId: input.actorId,
      action: AUDIT_ACTION.setTeam,
      entityType: "user",
      entityId: user.id,
      before: { teamId: user.teamId },
      after: { teamId: input.teamId },
    });
    return { changed: true };
  });
}

/** Cấp quyền riêng (khoá có trong catalog). Đã có dòng còn hiệu lực → không làm gì (mỗi cặp người × quyền tối đa 1 dòng hiệu lực). */
export async function grantPermission(
  db: PrismaClient,
  input: { actorId: string | null; userId: string; permission: string },
): Promise<{ changed: boolean }> {
  if (!isCatalogPermission(input.permission, CATALOG_KEYS)) throw new ActionError(V63_MSG.invalidPermission);
  const permission = input.permission;
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true } });
    if (!user) throw new ActionError(V63_MSG.userNotFound);
    const active = await tx.userPermission.findFirst({ where: { userId: user.id, permission, revokedAt: null }, select: { id: true } });
    if (active) return { changed: false };
    const row = await tx.userPermission.create({
      data: { userId: user.id, permission, grantedBy: input.actorId, createdBy: input.actorId, updatedBy: input.actorId },
      select: { id: true, grantedAt: true },
    });
    await audit(tx, {
      actorId: input.actorId,
      action: AUDIT_ACTION.grantPermission,
      entityType: "user",
      entityId: user.id,
      before: null,
      after: { permission, userPermissionId: row.id, grantedAt: row.grantedAt.toISOString() },
    });
    return { changed: true };
  });
}

/** Thu hồi quyền riêng: đặt revoked_at (không xoá dòng). Không có dòng hiệu lực → không làm gì. */
export async function revokePermission(
  db: PrismaClient,
  input: { actorId: string | null; userId: string; permission: string },
): Promise<{ changed: boolean }> {
  return db.$transaction(async (tx) => {
    const active = await tx.userPermission.findFirst({
      where: { userId: input.userId, permission: input.permission, revokedAt: null },
      select: { id: true, grantedAt: true },
    });
    if (!active) return { changed: false };
    const revokedAt = new Date();
    await tx.userPermission.update({ where: { id: active.id }, data: { revokedAt, updatedBy: input.actorId } });
    await audit(tx, {
      actorId: input.actorId,
      action: AUDIT_ACTION.revokePermission,
      entityType: "user",
      entityId: input.userId,
      before: { permission: input.permission, userPermissionId: active.id, revokedAt: null },
      after: { permission: input.permission, userPermissionId: active.id, revokedAt: revokedAt.toISOString() },
    });
    return { changed: true };
  });
}

/** Tạo team (tên bắt buộc, manager tuỳ chọn). */
export async function createTeam(
  db: PrismaClient,
  input: { actorId: string | null; name: string; managerId?: string | null },
): Promise<{ id: string }> {
  const name = normalizeTeamName(input.name);
  if (!name) throw new ActionError(V63_MSG.teamNameRequired);
  return db.$transaction(async (tx) => {
    if (input.managerId) {
      const manager = await tx.user.findUnique({ where: { id: input.managerId }, select: { id: true } });
      if (!manager) throw new ActionError(V63_MSG.userNotFound);
    }
    const team = await tx.team.create({
      data: { name, managerId: input.managerId ?? null, createdBy: input.actorId, updatedBy: input.actorId },
      select: { id: true, name: true, managerId: true },
    });
    await audit(tx, { actorId: input.actorId, action: AUDIT_ACTION.createTeam, entityType: "team", entityId: team.id, before: null, after: team });
    return { id: team.id };
  });
}

/** Lưu trữ team (archived_at — không xoá cứng). Đã lưu trữ → không làm gì. */
export async function archiveTeam(db: PrismaClient, input: { actorId: string | null; teamId: string }): Promise<{ changed: boolean }> {
  return db.$transaction(async (tx) => {
    const team = await tx.team.findUnique({ where: { id: input.teamId }, select: { id: true, archivedAt: true } });
    if (!team) throw new ActionError(V63_MSG.teamNotFound);
    if (team.archivedAt) return { changed: false };
    const archivedAt = new Date();
    await tx.team.update({ where: { id: team.id }, data: { archivedAt, updatedBy: input.actorId } });
    await audit(tx, {
      actorId: input.actorId,
      action: AUDIT_ACTION.archiveTeam,
      entityType: "team",
      entityId: team.id,
      before: { archivedAt: null },
      after: { archivedAt: archivedAt.toISOString() },
    });
    return { changed: true };
  });
}
