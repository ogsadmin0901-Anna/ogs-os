import "server-only";
import { db } from "@/lib/db";
import { requireSystemCeo } from "@/lib/data-hub/data-hub-access";
import { V63_ROLES, v63RoleKey } from "@/lib/rbac/v63-model";
import { v63GrantMapOf, v63RoleMatrix, type V63RoleMatrix } from "@/lib/rbac/v63-role-matrix-model";

// Bảng "Quyền theo vai trò" (OGS-186): đọc quyền THẬT của 5 vai trò v63_* trong DB (role_permission) — sau khi chạy file SQL của
// OGS-186 bảng khớp bảng Anna chốt 20/12. OGS-257: chỉ CEO V6.3 — loader tự kiểm requireSystemCeo. Luật ô ✓ ở v63-role-matrix-model.ts.

export async function loadV63RoleMatrix(): Promise<V63RoleMatrix> {
  await requireSystemCeo();
  const rows = await db.rolePermission.findMany({
    where: { role: { key: { in: V63_ROLES.map(v63RoleKey) } } },
    select: { role: { select: { key: true } }, permission: { select: { key: true } } },
  });
  return v63RoleMatrix(v63GrantMapOf(rows.map((r) => ({ roleKey: r.role.key, permissionKey: r.permission.key }))));
}
