import { isCeoRoleKey, V63_CEO_ROLE } from "@/lib/rbac/role-admin-model";
import { V63_MSG, V63_ROLES, v63CurrentRole, v63RolesOfUser, type V63Role } from "@/lib/rbac/v63-model";

// Ô "Vai trò V6.3" trong hộp sửa người dùng (OGS-219) — THUẦN, dùng chung máy chủ (src/actions/v63-access.ts, bộ nạp /users) và giao
// diện (src/components/users/user-management.tsx); test: v63-role-field-model.test.ts.
// - Đổi vai V6.3: CHỈ Admin (loại tài khoản ADMIN) hoặc CEO V6.3 ("v63_ceo" — OGS-226: vai CEO cũ "ceo" không còn được nhận). Vai khác — kể cả vai tự
//   tạo có quyền "Sửa phân quyền" (roles.manage) — bị từ chối (403 ở API).
// - Gán / gỡ vai CEO: luật cũ giữ nguyên (ceoOnlyV63RoleBlock — người làm phải giữ quyền cấp lương), Admin chưa là CEO thấy lựa chọn
//   CEO mờ.

export const V63_ROLE_EDIT_DENIED = "Chỉ CEO hoặc Admin được đổi vai trò";

/** Giá trị "Chưa gán" của ô chọn (CustomSelect cần chuỗi) ↔ null ở cột v63_role. */
export const V63_ROLE_UNSET = "none";

/** Thứ tự lựa chọn của ô: Chưa gán · CEO · Quản lý kinh doanh · Nhân viên kinh doanh · Tài chính · Nhân sự · Tài chính & Nhân sự (OGS-272: bỏ Kinh doanh & Vận hành). */
export const V63_ROLE_FIELD_VALUES: readonly (V63Role | typeof V63_ROLE_UNSET)[] = [V63_ROLE_UNSET, ...V63_ROLES];

export interface V63RoleEditorInput {
  /** Loại tài khoản (enum User.role) của người làm. */
  accountRole: string;
  /** Key vai trò RBAC đang gán cho người làm. */
  roleKeys: readonly string[];
}

/** Người làm được đổi ô Vai trò V6.3 không: Admin (loại tài khoản ADMIN) hoặc giữ vai trò CEO V6.3. */
export function canEditV63Role(actor: V63RoleEditorInput): boolean {
  return actor.accountRole === "ADMIN" || actor.roleKeys.some(isCeoRoleKey);
}

/** Giá trị ô ↔ cột: "none" / lạ → null. */
export function v63RoleFromField(value: string): string | null {
  return value === V63_ROLE_UNSET || value === "" ? null : value;
}

/** Cột → giá trị ô. Vai đã bỏ hiện thành vai thay thế (salesops → mgr — OGS-272): lưu lại là đổi hẳn sang vai đó. */
export function v63RoleToField(role: string | null | undefined): string {
  return v63CurrentRole(role) ?? V63_ROLE_UNSET;
}

/**
 * Trạng thái ô trong hộp sửa:
 * - "edit": đổi được (lựa chọn CEO có thể mờ — xem v63RoleOptionDisabled);
 * - "readonly": người xem không phải Admin / CEO — chỉ xem;
 * - "ceoLocked": đích đang là CEO mà người làm chưa là CEO — gỡ CEO cũng bị chặn nên chỉ xem;
 * - "bot": tài khoản hệ thống không nhận vai V6.3.
 */
export type V63RoleFieldMode = "edit" | "readonly" | "ceoLocked" | "bot";

export function v63RoleFieldMode(input: {
  canEdit: boolean;
  actorIsCeo: boolean;
  targetAccountRole: string;
  /** Vai của người được sửa — 1 mã (cột v63_role) hoặc danh sách (OGS-329). */
  targetV63Role: string | readonly string[] | null | undefined;
}): V63RoleFieldMode {
  if (input.targetAccountRole === "SYSTEM") return "bot";
  if (!input.canEdit) return "readonly";
  const target = input.targetV63Role;
  const isCeo = typeof target === "string" ? target === V63_CEO_ROLE : (target ?? []).includes(V63_CEO_ROLE);
  if (isCeo && !input.actorIsCeo) return "ceoLocked";
  return "edit";
}

/** Lựa chọn bị mờ: CEO khi người làm chưa là CEO (máy chủ vẫn chặn nếu gọi thẳng). */
export function v63RoleOptionDisabled(actorIsCeo: boolean, value: string): boolean {
  return value === V63_CEO_ROLE && !actorIsCeo;
}

// ---------- OGS-329: ô Vai trò chọn nhiều (danh sách tick) ----------

/** Các vai tick được, đúng thứ tự hiện nay (không còn dòng "Chưa gán" — phải chọn ít nhất 1 vai). */
export const V63_ROLE_CHOICES: readonly V63Role[] = V63_ROLES;

/** Vai đang giữ của 1 dòng người dùng → lựa chọn ban đầu của ô (vai chính đứng đầu; vai đã bỏ hiện thành vai thay thế). */
export function v63RolesToField(user: { v63Role?: string | null; v63Roles?: readonly string[] | null }): V63Role[] {
  return v63RolesOfUser({ v63Role: user.v63Role ?? null, v63Roles: user.v63Roles ?? [] });
}

/** Tick / bỏ tick 1 vai: tick thêm → nối vào cuối (vai tick đầu tiên là vai chính); bỏ tick → bỏ khỏi danh sách, giữ thứ tự còn lại. */
export function toggleV63Role(selected: readonly string[], value: string): string[] {
  return selected.includes(value) ? selected.filter((r) => r !== value) : [...selected, value];
}

/** Lỗi của ô trước khi lưu (null = hợp lệ): bỏ hết vai → "Chọn ít nhất 1 vai". */
export function v63RolesFieldError(selected: readonly string[]): string | null {
  return selected.length === 0 ? V63_MSG.rolesRequired : null;
}

/** Danh sách có khác lúc mở hộp không (so cả thứ tự — đổi vai chính cũng là đổi). */
export function v63RolesChanged(before: readonly string[], after: readonly string[]): boolean {
  return before.length !== after.length || before.some((r, i) => r !== after[i]);
}
