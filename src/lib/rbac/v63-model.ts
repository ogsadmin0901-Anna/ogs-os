import type { PermissionKey } from "@/lib/rbac/catalog";

// Vai trò V6.3 (OGS-166) — THUẦN, dùng chung server / client / script; test: v63-model.test.ts.
// Lưu ở cột User.v63_role (mã cố định, không dịch). null = người dùng cũ (Admin, Dev, QA, bot…): menu + quyền như trước.
// Mỗi mã ↔ 1 role hệ thống "v63_<mã>" trong bảng role (quyền theo V63_ROLE_GRANTS của catalog.ts).

export const V63_ROLES = ["ceo", "mgr", "staff", "fin", "ppl"] as const;
export type V63Role = (typeof V63_ROLES)[number];

/** Tiền tố key role trong bảng role. */
export const V63_ROLE_KEY_PREFIX = "v63_";

export function isV63Role(value: unknown): value is V63Role {
  return typeof value === "string" && (V63_ROLES as readonly string[]).includes(value);
}

/** Giá trị lạ / null → null (coi như người dùng cũ). */
export function parseV63Role(value: unknown): V63Role | null {
  return isV63Role(value) ? value : null;
}

/** Key role trong bảng role của 1 vai trò V6.3 (ceo → v63_ceo). */
export function v63RoleKey(role: V63Role): `v63_${V63Role}` {
  return `${V63_ROLE_KEY_PREFIX}${role}` as `v63_${V63Role}`;
}

/** Key role có phải role V6.3 không (để đồng bộ: chỉ giữ đúng 1 role v63_*, không đụng role cũ). */
export function isV63RoleKey(key: string): boolean {
  return key.startsWith(V63_ROLE_KEY_PREFIX) && isV63Role(key.slice(V63_ROLE_KEY_PREFIX.length));
}

/**
 * Đồng bộ phần gán vai trò khi đổi v63_role: từ các key role đang gán, trả key cần gỡ (role v63_* khác vai trò mới) và key cần thêm
 * (role v63_* của vai trò mới, nếu chưa có). Role cũ (admin, dev, ceo, hr…) không bao giờ nằm trong 2 danh sách.
 */
export function v63RoleSyncPlan(assignedRoleKeys: readonly string[], next: V63Role | null): { remove: string[]; add: string[] } {
  const target = next ? v63RoleKey(next) : null;
  const remove = assignedRoleKeys.filter((k) => isV63RoleKey(k) && k !== target);
  const add = target && !assignedRoleKeys.includes(target) ? [target] : [];
  return { remove, add };
}

// ---------- Câu báo (máy chủ) ----------

export const V63_MSG = {
  invalidRole: "Vai trò V6.3 không hợp lệ",
  botNoRole: "Tài khoản hệ thống (bot) không gán vai trò V6.3",
  userNotFound: "Không tìm thấy người dùng",
  teamNotFound: "Không tìm thấy team hoặc team đã lưu trữ",
  teamNameRequired: "Tên team là bắt buộc",
  invalidPermission: "Khoá quyền không có trong danh mục",
} as const;

/** Tên team: bỏ khoảng trắng thừa; 1–120 ký tự. null = không hợp lệ. */
export function normalizeTeamName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= 120 ? name : null;
}

/** Khoá quyền có trong catalog không (cấp quyền riêng chỉ nhận khoá có thật). */
export function isCatalogPermission(key: unknown, catalogKeys: readonly string[]): key is PermissionKey {
  return typeof key === "string" && catalogKeys.includes(key);
}

// ---------- Nhật ký (audit_log) ----------

export const AUDIT_ACTION = {
  setV63Role: "user.v63_role.set",
  setTeam: "user.team.set",
  grantPermission: "user_permission.grant",
  revokePermission: "user_permission.revoke",
  createTeam: "team.create",
  archiveTeam: "team.archive",
} as const;
export type AuditAction = (typeof AUDIT_ACTION)[keyof typeof AUDIT_ACTION];
