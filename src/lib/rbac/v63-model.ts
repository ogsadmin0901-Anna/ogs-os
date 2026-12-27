import type { PermissionKey } from "@/lib/rbac/catalog";

// Vai trò V6.3 (OGS-166) — THUẦN, dùng chung server / client / script; test: v63-model.test.ts.
// Lưu ở cột User.v63_role (mã cố định, không dịch, tối đa 10 ký tự). null = người dùng cũ (Admin, Dev, QA, bot…): menu + quyền như trước.
// Mỗi mã ↔ 1 role hệ thống "v63_<mã>" trong bảng role (quyền theo V63_ROLE_GRANTS của catalog.ts).

/** 5 vai đơn (OGS-166) — bảng quyền gốc, file SQL OGS-166 / OGS-186. */
export const V63_BASE_ROLES = ["ceo", "mgr", "staff", "fin", "ppl"] as const;
export type V63BaseRole = (typeof V63_BASE_ROLES)[number];

/**
 * Vai gộp (OGS-226, Anna chốt 23/12 — thay cho chọn nhiều vai): 1 mã ở cột v63_role mang quyền + mọi luật "có vai X" của các vai đơn
 * bên trong, mỗi vai có menu riêng (v63-nav-model.ts).
 *  - finppl = Tài chính & Nhân sự (Finance + People). Menu giống CEO, bỏ Tổng quan CEO.
 */
export const V63_COMBINED_ROLES = { finppl: ["fin", "ppl"] } as const satisfies Record<string, readonly V63BaseRole[]>;
export type V63CombinedRole = keyof typeof V63_COMBINED_ROLES;

/** Mọi mã ở cột User.v63_role chọn được: 5 vai đơn + vai gộp — cũng là thứ tự lựa chọn ở ô Vai trò. */
export const V63_ROLES = [...V63_BASE_ROLES, ...(Object.keys(V63_COMBINED_ROLES) as V63CombinedRole[])] as const;
export type V63Role = V63BaseRole | V63CombinedRole;

/**
 * Vai ĐÃ BỎ (không còn chọn được, không hiện ở ô Vai trò / bảng Quyền theo vai trò) → vai thay thế. Mã cũ còn nằm ở cột v63_role / role
 * v63_<mã> được gán (chưa chạy SQL đổi vai) thì code tính đúng như vai thay thế: menu, phạm vi xem, luật "có vai X", quyền (can.ts cộng
 * quyền của role thay thế).
 *  - salesops = Kinh doanh & Vận hành (OGS-226 v2) → mgr Quản lý kinh doanh (OGS-272, Anna chốt 26/12). Role v63_salesops vẫn để trong
 *    DB (không ai giữ) để quay lui. SQL đổi vai: prisma/sql/manual/2026-12-26-ogs272-1-doi-vai.sql.
 */
export const V63_RETIRED_ROLES = { salesops: "mgr" } as const satisfies Record<string, V63Role>;
export type V63RetiredRole = keyof typeof V63_RETIRED_ROLES;

function isV63RetiredRole(value: unknown): value is V63RetiredRole {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(V63_RETIRED_ROLES, value);
}

/** Mã đã bỏ → mã thay thế (salesops → mgr); mã khác giữ nguyên (kể cả lạ / null). */
export function v63CurrentRole<T>(value: T): T | V63Role {
  return isV63RetiredRole(value) ? V63_RETIRED_ROLES[value] : value;
}

/** Tiền tố key role trong bảng role. */
export const V63_ROLE_KEY_PREFIX = "v63_";

/** Mã chọn được (5 vai đơn + vai gộp). Vai đã bỏ (salesops) → false: không gán mới được. */
export function isV63Role(value: unknown): value is V63Role {
  return typeof value === "string" && (V63_ROLES as readonly string[]).includes(value);
}

/** Đọc cột v63_role: vai đã bỏ → vai thay thế (salesops → mgr — OGS-272); giá trị lạ / null → null (coi như người dùng cũ). */
export function parseV63Role(value: unknown): V63Role | null {
  const role = v63CurrentRole(value);
  return isV63Role(role) ? role : null;
}

/** Các vai đơn mà 1 vai bao gồm: vai đơn → chính nó; finppl → fin, ppl; salesops (đã bỏ) → mgr. Lạ / null → []. */
export function v63RoleParts(raw: string | null | undefined): V63BaseRole[] {
  const role = parseV63Role(raw);
  if (!role) return [];
  if (role in V63_COMBINED_ROLES) return [...V63_COMBINED_ROLES[role as V63CombinedRole]];
  return [role as V63BaseRole];
}

/**
 * HÀM DÙNG CHUNG kiểm "có vai X" (OGS-226): vai gộp được tính là có mọi vai đơn bên trong (finppl qua được mọi chỗ kiểm fin và ppl).
 * Mọi chỗ kiểm vai V6.3 dùng hàm này thay cho so sánh `role === "fin"`.
 */
export function v63HasRole(raw: string | null | undefined, want: V63Role): boolean {
  const role = parseV63Role(raw);
  if (!role) return false;
  if (role === want) return true;
  return want in V63_COMBINED_ROLES ? false : v63RoleParts(role).includes(want as V63BaseRole);
}

/** Mọi mã ở cột v63_role tính là có vai `want` (fin → fin, finppl; mgr → mgr, salesops đã bỏ) — dùng cho truy vấn theo cột v63_role. */
export function v63RolesWith(want: V63Role): string[] {
  return [...V63_ROLES, ...(Object.keys(V63_RETIRED_ROLES) as V63RetiredRole[])].filter((r) => v63HasRole(r, want));
}

/** Key role (bảng role) của mọi vai tính là có vai `want` (fin → v63_fin, v63_finppl; mgr → v63_mgr, v63_salesops) — luật theo key role được gán. */
export function v63RoleKeysWith(want: V63Role): string[] {
  return v63RolesWith(want).map((r) => `${V63_ROLE_KEY_PREFIX}${r}`);
}

/** Key role trong bảng role của 1 vai trò V6.3 (ceo → v63_ceo). */
export function v63RoleKey(role: V63Role): `v63_${V63Role}` {
  return `${V63_ROLE_KEY_PREFIX}${role}` as `v63_${V63Role}`;
}

/**
 * Key role có phải role V6.3 không — gồm role của vai đã bỏ (v63_salesops), để đồng bộ khi đổi vai gỡ được nó, không gán tay ở /roles
 * được, và vẫn xét nhóm vai. Role cũ (admin, sale, operation…) → false.
 */
export function isV63RoleKey(key: string): boolean {
  if (!key.startsWith(V63_ROLE_KEY_PREFIX)) return false;
  const code = key.slice(V63_ROLE_KEY_PREFIX.length);
  return isV63Role(code) || isV63RetiredRole(code);
}

/** Key role của vai đã bỏ → key role thay thế (v63_salesops → v63_mgr); key khác → null. Dùng ở can.ts để cộng quyền vai thay thế. */
export function v63RetiredRoleKeyTarget(key: string): `v63_${V63Role}` | null {
  if (!key.startsWith(V63_ROLE_KEY_PREFIX)) return null;
  const code = key.slice(V63_ROLE_KEY_PREFIX.length);
  return isV63RetiredRole(code) ? v63RoleKey(V63_RETIRED_ROLES[code]) : null;
}

/**
 * OGS-226 (bỏ vai cũ — P4, phương án A): key role dùng để xét NHÓM VAI (CEO / Tài chính / Nhân sự / Quản lý / Nhân viên). Có role v63_*
 * → chỉ xét role v63_* (role cũ như Kế toán, HR, CEO cũ, Sale, Operation không còn quyết định nhóm — quyền của chúng vẫn tính ở bảng
 * quyền). Chưa có vai V6.3 (Dev, QA, vai tự tạo…) → giữ nguyên danh sách như trước.
 */
export function v63GroupRoleKeys(roleKeys: readonly string[]): readonly string[] {
  const v63 = roleKeys.filter(isV63RoleKey);
  return v63.length ? v63 : roleKeys;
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
  invalidRole: "Vai trò không hợp lệ",
  botNoRole: "Tài khoản hệ thống (bot) không gán vai trò",
  /** Role v63_* chưa có trong DB (chưa chạy file SQL tạo vai — vd vai gộp OGS-226 ở prisma/sql/manual). */
  roleNotReady: "Vai trò này chưa được tạo trên hệ thống — nhờ quản trị chạy file SQL tạo vai rồi thử lại",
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
