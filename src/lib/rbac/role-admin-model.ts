import { ENUM_ROLE_TO_KEY } from "./catalog";

// Luật thuần của "ngăn chi tiết role" (OGS-127): bảng màu lưu được, ai đổi tên / xoá được role nào, các dòng nhật ký.
// Dùng chung cho máy chủ (src/actions/roles.ts) và giao diện (src/components/roles/role-detail-panel.tsx).

/** Key màu lưu ở cột role.color — cùng bảng màu ở src/components/permissions/role-colors.ts. */
export const ROLE_COLOR_KEYS = ["violet", "azure", "emerald", "cyan", "amber", "teal", "rose", "slate"] as const;
export type RoleColorKey = (typeof ROLE_COLOR_KEYS)[number];

export function isRoleColorKey(value: unknown): value is RoleColorKey {
  return typeof value === "string" && (ROLE_COLOR_KEYS as readonly string[]).includes(value);
}

/**
 * Role gắn với loại tài khoản (enum User.role: Admin / QA / Developer / Business Development / Operation). Không xoá được:
 * bước đồng bộ tự tạo lại và gán lại theo loại tài khoản (G1 của spec).
 */
export const ACCOUNT_TYPE_ROLE_KEYS: ReadonlySet<string> = new Set(Object.values(ENUM_ROLE_TO_KEY));

export const ADMIN_ONLY_ROLE_INFO = "Chỉ Admin hệ thống được đổi tên, màu, mô tả hay xoá role";
export const ADMIN_ROLE_LOCKED = "Role Admin khoá — không đổi tên / xoá được";
/** Gán / gỡ role Admin hay đổi role của tài khoản Admin — chỉ Admin (src/actions/roles.ts assignUserRoles). */
export const ADMIN_ROLE_ONLY = "Chỉ Admin mới được gán hoặc gỡ role Admin, hay đổi role của tài khoản Admin";
/** Tự đổi role của chính mình (không phải Admin) — cùng câu với ACCOUNT_MSG.selfRoleDenied. */
export const SELF_ASSIGN_DENIED = "Không tự đổi role của chính mình — nhờ Admin hoặc người quản lý role khác";

// ── OGS-421: không tự nâng quyền qua ma trận ─────────────────────────────────────────────────────────────────────────────
// Người có roles.manage mà không phải Admin / CEO không tự THÊM quyền cho vai trò mình đang giữ (gỡ bớt thì được). Mặc định chỉ CEO /
// Admin có roles.manage nên luật này không đổi quyền của ai — chỉ chặn đường tự nâng quyền nếu sau này vai khác được cấp roles.manage.
export const SELF_PERMISSION_DENIED = "Không tự thêm quyền cho vai trò mình đang giữ — nhờ CEO hoặc Quản trị";

/** Bật 1 ô ma trận cho vai trò người làm đang giữ, người làm không phải Admin / CEO → câu lỗi; được → null. */
export function selfPermissionBlock(input: { granted: boolean; actorHoldsRole: boolean; actorIsAdmin: boolean; actorIsCeo: boolean }): string | null {
  if (!input.granted || !input.actorHoldsRole || input.actorIsAdmin || input.actorIsCeo) return null;
  return SELF_PERMISSION_DENIED;
}

/** Cấp quyền riêng theo người (grantUserPermission) cho CHÍNH MÌNH, người làm không phải Admin / CEO → chặn (thu bớt thì được). */
export const SELF_USER_PERMISSION_DENIED = "Không tự cấp quyền riêng cho chính mình — nhờ CEO hoặc Quản trị";

/** Tự cấp quyền riêng cho mình khi không phải Admin / CEO → câu lỗi; được → null. */
export function selfUserPermissionBlock(input: { granted: boolean; isSelf: boolean; actorIsAdmin: boolean; actorIsCeo: boolean }): string | null {
  if (!input.granted || !input.isSelf || input.actorIsAdmin || input.actorIsCeo) return null;
  return SELF_USER_PERMISSION_DENIED;
}

// ── OGS-168 (Anna 19/12): chỉ CEO được gán / gỡ vai trò CEO, quyền xem lương và quyền cấp lương ───────────────────────────
// Admin hệ thống và người có roles.manage KHÔNG tự trao các thứ này (kể cả cho chính mình / cho vai trò của chính mình) — nếu không,
// họ tự thành "CEO" hoặc tự bật xem lương. "CEO" (người làm) = người giữ users.salary_grant (quyền "chỉ gán": Admin không tự có —
// catalog.ts; vai trò CEO cũ và vai trò V6.3 v63_ceo đều mang quyền này).

/**
 * Key vai trò RBAC "CEO" (luật CEO cuối cùng, người được đổi vai): vai trò V6.3 v63_ceo (OGS-166 — đi theo cột User.v63_role). OGS-226 (bỏ
 * vai cũ): vai CEO cũ ("ceo") không còn được nhận — vẫn là vai chỉ-CEO gán / gỡ được vì mang quyền xem lương / cấp lương (isCeoOnlyRole).
 */
export const CEO_ROLE_KEYS: readonly string[] = ["v63_ceo"];
/** Vai trò V6.3 của CEO (giá trị cột User.v63_role). */
export const V63_CEO_ROLE = "ceo";
/** Quyền cấp lương — người giữ = "CEO" (người làm). */
export const CEO_ONLY_PERMISSION = "users.salary_grant";
/** Quyền chỉ CEO bật / tắt được trên bảng phân quyền (cả quyền riêng từng người): cấp lương + xem lương (Anna 19/12). */
export const CEO_ONLY_PERMISSIONS: readonly string[] = [CEO_ONLY_PERMISSION, "hr.salary"];
export const CEO_ONLY_GRANT = "Chỉ CEO được gán hoặc gỡ vai trò CEO, quyền xem lương và quyền cấp lương";

export const isCeoRoleKey = (key: string): boolean => CEO_ROLE_KEYS.includes(key);
/**
 * Luật BẢO VỆ (ai được gán / gỡ), không phải luật cấp quyền: vai CEO cũ ("ceo") vẫn mang nhiều quyền (Tổng quan CEO, Finance, Commerce…)
 * nên vẫn chỉ CEO gán / gỡ được, kể cả khi Anna đã bỏ quyền lương khỏi vai này (OGS-226 giữ chặt như trước).
 */
const CEO_ONLY_ROLE_KEYS: readonly string[] = ["ceo", ...CEO_ROLE_KEYS];
export const isCeoOnlyPermission = (key: string): boolean => CEO_ONLY_PERMISSIONS.includes(key);

export interface CeoOnlyRoleInput {
  key: string;
  permKeys: readonly string[];
}

/** Vai trò chỉ CEO gán / gỡ được: vai trò CEO (cũ hoặc V6.3), hoặc vai trò đang mang quyền xem lương / cấp lương. */
export function isCeoOnlyRole(role: CeoOnlyRoleInput): boolean {
  return CEO_ONLY_ROLE_KEYS.includes(role.key) || role.permKeys.some(isCeoOnlyPermission);
}

/** Gán / gỡ vai trò cho 1 người: đụng vai trò chỉ-CEO mà người làm không phải CEO → câu lỗi; được → null. */
export function ceoOnlyAssignBlock(actorIsCeo: boolean, changedRoles: readonly CeoOnlyRoleInput[]): string | null {
  if (actorIsCeo) return null;
  return changedRoles.some(isCeoOnlyRole) ? CEO_ONLY_GRANT : null;
}

/**
 * Bật / tắt 1 ô bảng phân quyền (hoặc cấp / thu quyền riêng 1 người): ô xem lương / cấp lương mà người làm không phải CEO → câu lỗi;
 * được → null. Áp dụng cho mọi vai trò, kể cả vai trò của chính người sửa.
 */
export function ceoOnlyPermissionBlock(actorIsCeo: boolean, permKey: string): string | null {
  return !actorIsCeo && isCeoOnlyPermission(permKey) ? CEO_ONLY_GRANT : null;
}

/**
 * Đổi vai trò V6.3: thêm hoặc gỡ vai CEO mà người làm không phải CEO → câu lỗi; được → null. OGS-329: nhận 1 mã (cột v63_role) hoặc danh
 * sách vai (v63_roles) — chỉ xét vai CEO có trong / ngoài danh sách; đổi các vai khác của người đang là CEO (giữ CEO) không bị chặn ở đây.
 */
export function ceoOnlyV63RoleBlock(
  actorIsCeo: boolean,
  from: string | readonly string[] | null,
  to: string | readonly string[] | null,
): string | null {
  if (actorIsCeo) return null;
  const hasCeo = (v: string | readonly string[] | null) => (v === null ? false : typeof v === "string" ? v === V63_CEO_ROLE : v.includes(V63_CEO_ROLE));
  return hasCeo(from) !== hasCeo(to) ? CEO_ONLY_GRANT : null;
}

/** Nháp ma trận của người không phải CEO: ô xem lương / cấp lương luôn giữ như bản đã lưu (giao diện không cho đổi). */
export function keepCeoOnlyPermission(next: readonly string[], saved: readonly string[], actorIsCeo: boolean): string[] {
  if (actorIsCeo) return [...next];
  const rest = next.filter((key) => !isCeoOnlyPermission(key));
  return [...rest, ...CEO_ONLY_PERMISSIONS.filter((key) => saved.includes(key))];
}

export function roleHasUsersMessage(count: number): string {
  return `Role đang có ${count} người — gỡ hết người khỏi role rồi mới xoá được`;
}

export interface RoleDeleteInput {
  key: string;
  isSystem: boolean;
  isAdmin: boolean;
  userCount: number;
}

/** Lý do KHÔNG xoá được role (null = xoá được). Thứ tự: Admin → role gắn loại tài khoản → còn người. */
export function roleDeleteBlock(role: RoleDeleteInput): string | null {
  if (role.isAdmin) return ADMIN_ROLE_LOCKED;
  if (role.isSystem && ACCOUNT_TYPE_ROLE_KEYS.has(role.key)) {
    return "Role gắn với loại tài khoản — hệ thống tự tạo lại nếu xoá, nên không xoá được";
  }
  if (role.userCount > 0) return roleHasUsersMessage(role.userCount);
  return null;
}

export type RoleInfoField = "name" | "color" | "description";

export interface RoleInfo {
  name: string;
  color: string | null;
  description: string | null;
}

export interface RoleInfoChange {
  field: RoleInfoField;
  oldValue: string | null;
  newValue: string | null;
}

/** Các trường đổi giữa bản cũ và bản mới (mỗi trường 1 dòng nhật ký). Không đổi gì → []. */
export function roleInfoChanges(before: RoleInfo, after: RoleInfo): RoleInfoChange[] {
  const fields: RoleInfoField[] = ["name", "color", "description"];
  return fields
    .filter((field) => (before[field] ?? null) !== (after[field] ?? null))
    .map((field) => ({ field, oldValue: before[field] ?? null, newValue: after[field] ?? null }));
}
