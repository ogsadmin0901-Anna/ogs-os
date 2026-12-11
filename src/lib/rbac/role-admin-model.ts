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
