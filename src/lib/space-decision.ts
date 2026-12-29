import type { SpaceMemberRole } from "@prisma/client";
import {
  applicableSpacePermissions,
  builtInSpaceRoleName,
  defaultRolePermissions,
  MEMBER_ROLE_KEY,
  normalizeRolePermissions,
  OWN_PERMISSION,
  OWNER_ROLE_KEY,
  resolveSpacePermission,
  spacePermissionLabel,
  withImpliedPermissions,
  type AccessLevel,
  type BuiltInSpaceRoleKey,
  type SpacePermission,
} from "@/lib/space-permissions";
import { isCustomerWriteKey } from "@/lib/tasks/work-view-model";
import { CEO_SPACE_POWER_KEYS } from "@/lib/ceo-power-model";

// Quyết định quyền trong space — phần THUẦN (không DB, không server-only) để unit test được. Nạp dữ liệu + API cho
// server action ở @/lib/permissions và @/lib/authz (re-export mọi thứ ở đây). Mô hình: docs/SPACE-ROLES.md.

/** Hành động trên work item suy ra từ quyền (câu báo "không có quyền sửa / xoá mục này"). */
export type WorkAction = "create" | "edit" | "delete";
export type AccessRule =
  | { kind: "read" }
  | { kind: "manage" }
  | { kind: "permission"; key: SpacePermission; action: WorkAction | null };

const KEY_ACTION: Partial<Record<SpacePermission, WorkAction>> = {
  "issue.create": "create",
  "issue.edit": "edit",
  "issue.delete": "delete",
  "customer.create": "create",
  "customer.edit": "edit",
  "customer.delete": "delete",
};

/** level → luật. Chuỗi lạ lúc chạy được coi là "space.manage", không bao giờ mở rộng quyền. */
export function resolveAccessLevel(level: AccessLevel): AccessRule {
  const key = resolveSpacePermission(level);
  if (key === "space.view") return { kind: "read" };
  if (key === "space.manage") return { kind: "manage" };
  return { kind: "permission", key, action: KEY_ACTION[key] ?? null };
}

/** Vai trò hiệu lực của 1 thành viên trong space. */
export interface SpaceMembership {
  /** Enum cũ (tương thích): OWNER ⇔ vai trò "owner". */
  role: SpaceMemberRole;
  /** Id dòng SpaceRole; null = space chưa có dòng vai trò → dùng ma trận mặc định. */
  roleId: string | null;
  /** owner | manager | member | viewer | slug vai trò tuỳ chỉnh. */
  roleKey: string;
  roleName: string;
  isOwner: boolean;
  /** Enum SpaceType (dạng chuỗi). */
  spaceType: string;
  /** Quyền hiệu lực (Owner = mọi quyền áp cho loại space; luôn có "space.view"; đã gồm quyền ngầm — IMPLIED_SPACE_PERMISSIONS). */
  permissions: ReadonlySet<SpacePermission>;
}

/** Đầu vào của quyết định quyền trong 1 space. */
export interface SpaceActor {
  userId: string;
  spaceId: string;
  isAdmin: boolean;
  /** null = không phải thành viên. */
  membership: SpaceMembership | null;
  /**
   * OGS-174: Finance chỉ đọc hồ sơ khách (isCustomerReadOnly của bảng quyền V6.3) — mọi quyền ghi customer.* (tạo / sửa / xoá / nhập…)
   * bị tắt, kể cả Owner space. Không truyền = false.
   */
  customerReadOnly?: boolean;
  /**
   * OGS-374: người gọi là CEO V6.3 (người thật) → có CEO_SPACE_POWER_KEYS (xem space, sửa / xoá Task, Project) ở MỌI space, kể cả không là
   * thành viên. Không truyền = false.
   */
  ceoPower?: boolean;
}

/** Dòng SpaceRole tối thiểu để dựng membership. */
export interface SpaceRoleLike {
  id: string;
  key: string;
  name: string;
  permissions: readonly string[];
}

// ---------- Câu báo lỗi (dùng chung, để e2e so khớp được) ----------

/** Không phải thành viên, kể cả khi space không tồn tại (không lộ space nào có thật). */
export const SPACE_FORBIDDEN = "Bạn không phải thành viên của space này";
/** Chỉ ADMIN thấy câu này (ADMIN xem được mọi space nên không có gì để giấu). */
export const SPACE_NOT_FOUND = "Space không tồn tại";
export const MANAGE_DENIED = "Thao tác này cần quyền “Quản trị space” (Owner hoặc vai trò được cấp)";
const DELETE_DENIED = "Bạn không có quyền xoá trong space này";

const DENIED: Partial<Record<SpacePermission, string>> = {
  "space.view": SPACE_FORBIDDEN,
  "space.manage": MANAGE_DENIED,
  "issue.create": "Bạn không có quyền tạo mục trong space này",
  "issue.edit": "Bạn không có quyền sửa trong space này",
  "issue.delete": DELETE_DENIED,
  "issue.decide": "Bạn không có quyền quyết định ở Discovery trong space này",
  "sprint.manage": "Bạn không có quyền quản lý sprint trong space này",
  "sprint.delete": DELETE_DENIED,
  "release.manage": "Bạn không có quyền quản lý release trong space này",
  "release.delete": DELETE_DENIED,
  "sheet.manage": "Bạn không có quyền tạo / sửa sheet trong space này",
  "sheet.delete": DELETE_DENIED,
  "customer.create": "Bạn không có quyền tạo khách hàng trong space này",
  "customer.edit": "Bạn không có quyền sửa khách hàng trong space này",
  "customer.delete": "Bạn không có quyền xoá khách hàng trong space này",
  "pipeline.manage": "Bạn không có quyền cấu hình pipeline trong space này",
};

/** Câu báo khi thành viên thiếu quyền `level` trong space. */
export function spaceDeniedMessage(level: AccessLevel): string {
  const key = resolveSpacePermission(level);
  return DENIED[key] ?? `Bạn chưa được cấp quyền "${spacePermissionLabel(key)}" trong space này`;
}

// ---------- Vai trò hiệu lực ----------

/** Vai trò dựng sẵn dùng khi thành viên chưa được gán vai trò (theo enum cũ). */
export function fallbackRoleKey(role: SpaceMemberRole): BuiltInSpaceRoleKey {
  return role === "OWNER" ? OWNER_ROLE_KEY : MEMBER_ROLE_KEY;
}

/**
 * Dựng SpaceMembership. `role` = dòng SpaceRole của thành viên (hoặc dòng cùng key fallback của space); null = space
 * chưa có dòng vai trò → ma trận mặc định của vai trò fallback theo enum. Owner = mọi quyền áp cho loại space.
 * Quyền hiệu lực = ma trận + quyền ngầm (vd quản lý / điều chỉnh kho ⇒ xem kho).
 */
export function buildSpaceMembership(enumRole: SpaceMemberRole, spaceType: string, role: SpaceRoleLike | null): SpaceMembership {
  const fallback = fallbackRoleKey(enumRole);
  const roleKey = role?.key ?? fallback;
  const isOwner = roleKey === OWNER_ROLE_KEY;
  const permissions = isOwner
    ? applicableSpacePermissions(spaceType)
    : role
      ? normalizeRolePermissions(role.permissions, spaceType)
      : defaultRolePermissions(fallback, spaceType);
  return {
    role: enumRole,
    roleId: role?.id ?? null,
    roleKey,
    roleName: role?.name ?? builtInSpaceRoleName(fallback),
    isOwner,
    spaceType,
    permissions: new Set(withImpliedPermissions(permissions)),
  };
}

// ---------- Quyết định ----------

/** ADMIN được hết; không phải thành viên không được gì; Owner được hết; còn lại theo ma trận của vai trò. */
export function decideSpaceAccess(actor: SpaceActor, level: AccessLevel): boolean {
  const key = resolveSpacePermission(level);
  if (actor.customerReadOnly && isCustomerWriteKey(key)) return false;
  if (actor.isAdmin) return true;
  if (actor.ceoPower && CEO_SPACE_POWER_KEYS.has(key)) return true;
  const membership = actor.membership;
  if (!membership) return false;
  return key === "space.view" || membership.isOwner || membership.permissions.has(key);
}

/**
 * Quyền trên MỘT đối tượng có chủ (work item, khách hàng, đơn hàng — OWN_PERMISSION): có quyền "của người khác" (vd
 * "issue.edit") là được; không thì phải có quyền "của mình" (vd "issue.edit_own") VÀ `isOwn` (mình tạo / được giao /
 * phụ trách đối tượng). Key không có cặp "của mình" → như decideSpaceAccess.
 */
export function decideOwnedAccess(actor: SpaceActor, level: AccessLevel, isOwn: boolean): boolean {
  if (decideSpaceAccess(actor, level)) return true;
  const own = OWN_PERMISSION[resolveSpacePermission(level)];
  return !!own && isOwn && decideSpaceAccess(actor, own);
}

/** `userId` là người tạo / được giao / phụ trách (bỏ qua giá trị null / thiếu). */
export function isOwnedBy(userId: string, ...ownerIds: (string | null | undefined)[]): boolean {
  return ownerIds.some((id) => !!id && id === userId);
}

/** Quyền hiệu lực (để gửi xuống UI). ADMIN = mọi quyền áp cho loại space; không phải thành viên = []. */
export function effectiveSpacePermissions(actor: SpaceActor, spaceType: string): SpacePermission[] {
  const keys = applicableSpacePermissions(spaceType).filter((key) => !(actor.customerReadOnly && isCustomerWriteKey(key)));
  if (actor.isAdmin) return keys;
  const membership = actor.membership;
  return keys.filter((key) => (actor.ceoPower && CEO_SPACE_POWER_KEYS.has(key)) || !!membership?.permissions.has(key));
}
