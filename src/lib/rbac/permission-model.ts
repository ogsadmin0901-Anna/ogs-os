import { EXPLICIT_ONLY_PERMISSIONS, PERMISSIONS, type PermissionKey } from "@/lib/rbac/catalog";

// Luật quyền hiệu lực (THUẦN — test ở permission-model.test.ts). can.ts đọc DB rồi gọi các hàm ở đây.

export interface UserGrants {
  /** enum User.role = ADMIN hoặc được gán role isAdmin → có mọi quyền THƯỜNG. */
  isAdmin: boolean;
  /** Tài khoản hệ thống (bot AI, enum SYSTEM). */
  isSystem: boolean;
  /** Key quyền của MỌI role được gán (kể cả role admin) + quyền riêng còn hiệu lực (user_permissions — OGS-166). */
  keys: ReadonlySet<string>;
  /** Vai trò V6.3 (OGS-166): ceo | mgr | staff | fin | ppl; null / không có = người dùng cũ (menu + chặn link như trước). */
  v63Role?: string | null;
}

/**
 * Gộp quyền thực tế (OGS-166): quyền của mọi role được gán (role cũ + role v63_*) + quyền riêng còn hiệu lực (revokedAt = null — người
 * gọi đã lọc). Thứ tự không quan trọng; trùng thì gộp.
 */
export function mergePermissionKeys(roleKeys: Iterable<string>, userPermissionKeys: Iterable<string>): Set<string> {
  const keys = new Set<string>(roleKeys);
  for (const k of userPermissionKeys) keys.add(k);
  return keys;
}

/**
 * Có quyền `perm` không. Quyền thường: admin luôn có. Quyền trong EXPLICIT_ONLY_PERMISSIONS (lương — OGS-68): chỉ khi 1 role được
 * gán mang đúng quyền đó, admin KHÔNG tự có, bot không bao giờ có.
 */
export function hasPermission(grants: UserGrants, perm: PermissionKey): boolean {
  if (EXPLICIT_ONLY_PERMISSIONS.has(perm)) return !grants.isSystem && grants.keys.has(perm);
  return grants.isAdmin || grants.keys.has(perm);
}

/** Mọi key quyền hiệu lực (theo thứ tự catalog) — gate UI. */
export function permissionKeysOf(grants: UserGrants): PermissionKey[] {
  return PERMISSIONS.map((p) => p.key).filter((k) => hasPermission(grants, k));
}
