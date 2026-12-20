import { PERMISSIONS, PERMISSION_MODULES, V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
import { V63_ROLES, v63RoleKey, type V63Role } from "@/lib/rbac/v63-model";

// Bảng "Quyền theo vai trò" (OGS-183 — tab của trang Hệ thống, thay trang tạm Bản đồ module & quyền). THUẦN — đọc V63_ROLE_GRANTS
// lúc render, không API / DB. Hàng = 5 vai trò V6.3, cột = module có ít nhất 1 vai trò được cấp quyền (thứ tự PERMISSION_MODULES).
// Ô ✓ = vai trò có ÍT NHẤT 1 quyền của module đó. Test: v63-role-matrix-model.test.ts.

export interface V63RoleMatrix {
  roles: readonly V63Role[];
  /** Key module (PERMISSION_MODULES) — nhãn dịch ở common.permissionCatalog.module.<key>. */
  modules: readonly string[];
  /** cells[role][module] = vai trò có quyền trong module. */
  cells: Readonly<Record<V63Role, Readonly<Record<string, boolean>>>>;
}

const MODULE_OF = new Map<PermissionKey, string>(PERMISSIONS.map((p) => [p.key, p.module]));

export function v63RoleMatrix(grants: Readonly<Record<`v63_${V63Role}`, readonly PermissionKey[]>> = V63_ROLE_GRANTS): V63RoleMatrix {
  const byRole = {} as Record<V63Role, Set<string>>;
  for (const role of V63_ROLES) {
    byRole[role] = new Set(grants[v63RoleKey(role)].map((k) => MODULE_OF.get(k)).filter((m): m is string => !!m));
  }
  const used = new Set(V63_ROLES.flatMap((r) => [...byRole[r]]));
  const modules = PERMISSION_MODULES.map((m) => m.key).filter((k) => used.has(k));
  const cells = {} as Record<V63Role, Record<string, boolean>>;
  for (const role of V63_ROLES) cells[role] = Object.fromEntries(modules.map((m) => [m, byRole[role].has(m)]));
  return { roles: V63_ROLES, modules, cells };
}
