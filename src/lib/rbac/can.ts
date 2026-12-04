import { cache } from "react";
import { db } from "@/lib/db";
import { PERMISSIONS, type PermissionKey } from "@/lib/rbac/catalog";

/**
 * Tính quyền hiệu lực của 1 user (server-only). ADMIN luôn full access:
 * enum User.role === "ADMIN" HOẶC được gán role có isAdmin → trả "ALL" (bypass).
 * Cache theo request (React cache) để tránh query N lần trong cùng 1 request.
 */
export const getEffectivePermissions = cache(async (userId: string): Promise<Set<string> | "ALL"> => {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      roleAssignments: {
        select: {
          role: {
            select: {
              isAdmin: true,
              rolePermissions: { select: { permission: { select: { key: true } } } },
            },
          },
        },
      },
    },
  });
  if (!user) return new Set();
  if (user.role === "ADMIN" || user.roleAssignments.some((a) => a.role.isAdmin)) return "ALL";

  const set = new Set<string>();
  for (const a of user.roleAssignments) {
    for (const rp of a.role.rolePermissions) set.add(rp.permission.key);
  }
  return set;
});

/** user có quyền `perm` không? (admin → luôn true). Pure, KHÔNG throw — dùng cho UI/điều kiện. */
export async function can(userId: string, perm: PermissionKey): Promise<boolean> {
  const eff = await getEffectivePermissions(userId);
  return eff === "ALL" || eff.has(perm);
}

/** Danh sách key quyền hiệu lực để gate UI. admin → trả mọi key trong catalog. */
export async function getMyPermissionKeys(userId: string): Promise<PermissionKey[]> {
  const eff = await getEffectivePermissions(userId);
  if (eff === "ALL") return PERMISSIONS.map((p) => p.key);
  return PERMISSIONS.map((p) => p.key).filter((k) => eff.has(k));
}

/** Admin hệ thống: enum User.role ADMIN hoặc được gán role có isAdmin (cùng luật bypass của `can`). Dùng cho việc CHỈ admin làm (Cài đặt giao diện — OGS-9). */
export async function isAdminUser(userId: string): Promise<boolean> {
  return (await getEffectivePermissions(userId)) === "ALL";
}
