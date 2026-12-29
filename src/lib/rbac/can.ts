import { cache } from "react";
import { db } from "@/lib/db";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { effectiveKeys, hasPermission, mergePermissionKeys, permissionKeysOf, type UserGrants } from "@/lib/rbac/permission-model";
import { v63CurrentRole, v63RetiredRoleKeyTarget, v63RolesOfUser } from "@/lib/rbac/v63-model";

/**
 * Quyền của 1 user (server-only): cờ admin + key quyền của mọi role được gán (role cũ + role v63_*) + quyền riêng còn hiệu lực
 * (user_permissions, OGS-166). Cache theo request (React cache) để tránh query N lần — đổi vai có hiệu lực từ request kế tiếp.
 * OGS-329: HÀM GỘP QUYỀN — tài khoản nhiều vai V6.3 có 1 role v63_* cho mỗi vai → keys = hợp quyền mọi vai; v63Roles = mọi vai đang giữ.
 * ADMIN (enum User.role === "ADMIN" HOẶC role isAdmin) có mọi quyền THƯỜNG; quyền "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS — lương,
 * OGS-68) admin không tự có (luật ở permission-model.ts).
 */
export const getUserGrants = cache(async (userId: string): Promise<UserGrants> => {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      salaryAccess: true,
      v63Role: true,
      v63Roles: true,
      userPermissions: { where: { revokedAt: null }, select: { permission: true } },
      roleAssignments: {
        select: {
          role: {
            select: {
              key: true,
              isAdmin: true,
              rolePermissions: { select: { permission: { select: { key: true } } } },
            },
          },
        },
      },
    },
  });
  if (!user) return { isAdmin: false, isSystem: false, keys: new Set(), v63Role: null, v63Roles: [] };
  const isSystem = user.role === "SYSTEM";
  const roleKeys = user.roleAssignments.flatMap((a) => a.role.rolePermissions.map((rp) => rp.permission.key));
  // OGS-272: còn gán role của vai đã bỏ (v63_salesops — chưa chạy SQL đổi vai) → cộng thêm quyền THẬT của role thay thế (v63_mgr) để
  // người đó có quyền như Quản lý kinh doanh, không mất quyền đang có.
  const retiredTargets = [...new Set(user.roleAssignments.map((a) => v63RetiredRoleKeyTarget(a.role.key)).filter((k) => k !== null))];
  if (retiredTargets.length) {
    const targets = await db.role.findMany({
      where: { key: { in: retiredTargets } },
      select: { rolePermissions: { select: { permission: { select: { key: true } } } } },
    });
    for (const r of targets) for (const rp of r.rolePermissions) roleKeys.push(rp.permission.key);
  }
  return {
    isAdmin: user.role === "ADMIN" || user.roleAssignments.some((a) => a.role.isAdmin),
    isSystem,
    // OGS-166: quyền role + quyền riêng còn hiệu lực; OGS-168: + quyền xem lương CEO bật riêng (User.salaryAccess).
    keys: effectiveKeys(mergePermissionKeys(roleKeys, user.userPermissions.map((p) => p.permission)), { salaryAccess: user.salaryAccess, isSystem }),
    // Bot không bao giờ theo menu V6.3 (spec mục 9) — kể cả khi cột bị ghi tay.
    // OGS-272: mã vai đã bỏ (salesops) đọc thành vai thay thế (mgr).
    v63Role: isSystem ? null : v63CurrentRole(user.v63Role),
    // OGS-329: hàm gộp dùng chung — danh sách mọi vai đang giữ (vai chính đứng đầu). Bot không có vai.
    v63Roles: isSystem ? [] : v63RolesOfUser(user),
  };
});

/**
 * Quyền hiệu lực kiểu cũ: admin → "ALL", còn lại → tập key. CHÚ Ý: "ALL" KHÔNG gồm quyền lương — kiểm quyền lương luôn qua can().
 */
export const getEffectivePermissions = cache(async (userId: string): Promise<Set<string> | "ALL"> => {
  const grants = await getUserGrants(userId);
  return grants.isAdmin ? "ALL" : new Set(grants.keys);
});

/** user có quyền `perm` không? (admin → true, trừ quyền "chỉ gán" như lương). Pure, KHÔNG throw — dùng cho UI/điều kiện. */
export async function can(userId: string, perm: PermissionKey): Promise<boolean> {
  return hasPermission(await getUserGrants(userId), perm);
}

/** Danh sách key quyền hiệu lực để gate UI (admin → mọi key thường trong catalog). */
export async function getMyPermissionKeys(userId: string): Promise<PermissionKey[]> {
  return permissionKeysOf(await getUserGrants(userId));
}

/** Admin hệ thống: enum User.role ADMIN hoặc được gán role có isAdmin (cùng luật bypass của `can`). Dùng cho việc CHỈ admin làm (Cài đặt giao diện — OGS-9). */
export async function isAdminUser(userId: string): Promise<boolean> {
  return (await getUserGrants(userId)).isAdmin;
}
