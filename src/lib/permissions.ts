import "server-only";
import type { Prisma, SpaceMemberRole, SpaceType } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { LEGACY_SCHEME_KEYS, type AccessLevel, type LegacySchemeKey } from "@/lib/space-permissions";
import { idsInWorkView, loadWorkViewScope } from "@/lib/tasks/work-view-server";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import {
  buildSpaceMembership,
  decideOwnedAccess,
  decideSpaceAccess,
  fallbackRoleKey,
  spaceDeniedMessage,
  type SpaceMembership,
} from "@/lib/space-decision";

// Lõi phân quyền theo SPACE. Chính sách đầy đủ ở docs/AUTHZ.md, mô hình vai trò ở docs/SPACE-ROLES.md.
// Server-only, KHÔNG "use server": các hàm ở đây nhận userId tuỳ ý nên không được thành endpoint.
// Server action dùng @/lib/authz (nhận session của requireAuth).
//
// Chính sách (owner chốt 2026-10-22 — vai trò theo space):
//  - Global ADMIN (enum User.role === "ADMIN") qua mọi kiểm tra space. Không phải thành viên thì không có quyền gì.
//  - Mỗi thành viên có ĐÚNG 1 vai trò của space (SpaceMember.spaceRoleId → SpaceRole). Quyền = ma trận của vai trò đó
//    (key ở src/lib/space-permissions.ts). Owner luôn có mọi quyền. Mọi thành viên đều xem được space ("space.view").
//  - Chưa gán vai trò (spaceRoleId null — space tạo trước khi có vai trò / tạo thẳng bằng Prisma): theo enum
//    (OWNER → owner, MEMBER → member) — dùng dòng vai trò cùng key của space nếu có, không thì ma trận mặc định.
//  - Mức cũ (read / create / edit / delete / manage) và key scheme cũ (create_issue…) vẫn nhận: ánh xạ sang key mới
//    (resolveSpacePermission). PermissionScheme KHÔNG còn được đọc.
//  - Security level của work item KHÔNG có bypass ADMIN (như getWorkItem): chỉ thành viên level đó xem được.

export type { AccessLevel, SpaceAccessLevel, SpacePermission } from "@/lib/space-permissions";
/** @deprecated Key của permission scheme cũ — vẫn nhận làm `level`. Code mới dùng key SpacePermission ("issue.edit"…). */
export type SpacePermissionKey = LegacySchemeKey;
/** @deprecated Xem SpacePermissionKey. */
export const SPACE_PERMISSION_KEYS = LEGACY_SCHEME_KEYS;

export {
  buildSpaceMembership,
  decideSpaceAccess,
  effectiveSpacePermissions,
  fallbackRoleKey,
  MANAGE_DENIED,
  resolveAccessLevel,
  SPACE_FORBIDDEN,
  SPACE_NOT_FOUND,
  spaceDeniedMessage,
} from "@/lib/space-decision";
export type { AccessRule, SpaceActor, SpaceMembership, SpaceRoleLike } from "@/lib/space-decision";

// ---------- Người gọi ----------

declare const verifiedSession: unique symbol;
/**
 * Dấu "đã kiểm" (chỉ ở mức kiểu, không có giá trị lúc chạy). Chỉ requireAuth() / getActiveRouteSession()
 * (@/lib/require-auth) gắn dấu này, sau khi đọc lại user từ DB.
 */
export interface VerifiedSessionBrand {
  readonly [verifiedSession]: true;
}

/**
 * Người gọi đã xác thực: object requireAuth() / getActiveRouteSession() trả về (role đọc lại từ DB, user còn tồn tại và
 * chưa bị khoá). Session thô của auth() KHÔNG truyền vào được (thiếu brand → lỗi tsc), vì role trong JWT có thể đã cũ
 * và JWT không bị thu hồi khi user bị khoá.
 */
export interface AuthzSession extends VerifiedSessionBrand {
  user: {
    id: string;
    role?: string | null;
    /**
     * OGS-146: loại space người gọi KHÔNG được vào (thiếu quyền "Xem Dự án & Công việc" → SCRUM / DISCOVERY; [] = không chặn).
     * requireAuth tính lúc xác thực (src/lib/rbac/project-gate-model.ts); các hàm của @/lib/authz coi space bị chặn như space mình
     * không phải thành viên.
     */
    blockedSpaceTypes: readonly SpaceType[];
    /**
     * OGS-174: phạm vi xem việc theo bảng quyền V6.3 (vai trò × Không gian). requireAuth tính lại mỗi lượt xác thực
     * (src/lib/tasks/work-view-server.ts); readableWorkItemWhere và các đường đọc ngoài space AND thêm workViewWhere(workScope).
     */
    workScope: WorkViewScope;
  };
}

/** Global ADMIN của kiểm tra space = enum User.role "ADMIN" (role RBAC isAdmin không tính, như mọi helper space trước đây). */
export function isSystemAdmin(session: AuthzSession): boolean {
  return session.user.role === "ADMIN";
}

// ---------- Vai trò hiệu lực ----------

const ROLE_SELECT = { id: true, key: true, name: true, permissions: true } satisfies Prisma.SpaceRoleSelect;

/** Vai trò hiệu lực của userId trong space; null = không phải thành viên (hoặc id không hợp lệ). 1–2 query. */
export async function getSpaceMembership(spaceId: string, userId: string): Promise<SpaceMembership | null> {
  if (!isId(spaceId) || !isId(userId)) return null;
  const member = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId } },
    select: { role: true, spaceRole: { select: ROLE_SELECT }, space: { select: { type: true } } },
  });
  if (!member) return null;
  const role =
    member.spaceRole ??
    (await db.spaceRole.findUnique({
      where: { spaceId_key: { spaceId, key: fallbackRoleKey(member.role) } },
      select: ROLE_SELECT,
    }));
  return buildSpaceMembership(member.role, member.space.type, role);
}

/** Vai trò (enum cũ) của userId trong space; null = không phải thành viên (hoặc id không hợp lệ). */
export async function getSpaceMemberRole(spaceId: string, userId: string): Promise<SpaceMemberRole | null> {
  if (!isId(spaceId) || !isId(userId)) return null;
  const member = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId } },
    select: { role: true },
  });
  return member?.role ?? null;
}

// ---------- Quyết định ----------

/**
 * userId BẤT KỲ có quyền `permission` trong space không (vd kiểm người được giao, cờ UI).
 * User không tồn tại / bị khoá / id không hợp lệ → false. Không throw. Server action kiểm người gọi bằng @/lib/authz.
 */
export async function userHasPermission(userId: string, spaceId: string, permission: AccessLevel): Promise<boolean> {
  if (!isId(userId) || !isId(spaceId)) return false;
  const [user, membership] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { role: true, accountStatus: true } }),
    getSpaceMembership(spaceId, userId),
  ]);
  if (!user || user.accountStatus === "LOCKED") return false;
  return decideSpaceAccess({ userId, spaceId, isAdmin: user.role === "ADMIN", membership }, permission);
}

/**
 * Như userHasPermission cho 1 đối tượng CÓ CHỦ (decideOwnedAccess): quyền "của người khác", hoặc quyền "của mình" khi
 * `isOwn` (userId là người tạo / được giao / phụ trách đối tượng).
 */
export async function userHasOwnedPermission(
  userId: string,
  spaceId: string,
  permission: AccessLevel,
  isOwn: boolean,
): Promise<boolean> {
  if (!isId(userId) || !isId(spaceId)) return false;
  const [user, membership] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { role: true, accountStatus: true } }),
    getSpaceMembership(spaceId, userId),
  ]);
  if (!user || user.accountStatus === "LOCKED") return false;
  return decideOwnedAccess({ userId, spaceId, isAdmin: user.role === "ADMIN", membership }, permission, isOwn);
}

/** Như userHasPermission nhưng ném ActionError(spaceDeniedMessage(permission)) khi thiếu quyền. */
export async function requireSpacePermission(userId: string, spaceId: string, permission: AccessLevel): Promise<void> {
  if (!(await userHasPermission(userId, spaceId, permission))) throw new ActionError(spaceDeniedMessage(permission));
}

/** @deprecated Tên cũ (3 đối số) chuyển từ enterprise.ts. Code mới dùng assertSpaceAccess / assertWorkItemAccess (@/lib/authz). */
export const requirePermission = requireSpacePermission;

// ---------- Security level của work item (không bypass ADMIN) ----------

/**
 * Điều kiện Prisma: work item không có security level, hoặc userId là thành viên level đó.
 * Bọc trong AND để lỡ spread cùng `OR` của người gọi cũng không bị ghi đè; vẫn nên gộp bằng `{ AND: [this, filter] }`.
 */
export function securityLevelWhere(userId: string): Prisma.WorkItemWhereInput {
  return { AND: [{ OR: [{ securityLevelId: null }, { securityLevel: { members: { some: { userId } } } }] }] };
}

// ---------- Việc Riêng tư (OGS-175) — không bypass ADMIN / CEO ----------
// 2 bản của 1 hàm lọc dùng chung: cho người (chỉ người tạo thấy việc Riêng tư) và cho agent / bot / MCP / connector (luôn loại).
// Client `db` (src/lib/db.ts) đã TỰ gắn điều kiện này vào mọi truy vấn theo người xem của request — gọi tay chỉ khi cần điều kiện tường
// minh (vd SQL thô / client gốc không lọc). Luật + test: src/lib/private-work-model.ts.
export {
  privateWorkWhereForUser as privateWorkWhere,
  privateWorkWhereForAgent as agentPrivateWorkWhere,
} from "@/lib/private-work-model";

/**
 * Id trong `ids` mà userId thấy theo bảng quyền V6.3 (OGS-174, vai trò × Không gian). CEO / Admin / bot: trả nguyên. 1 query cho cả lô.
 */
async function workViewAllowedIds(ids: readonly string[], userId: string): Promise<Set<string>> {
  return idsInWorkView(await loadWorkViewScope(userId), ids);
}

/**
 * Kiểm security level + bảng quyền V6.3 (OGS-174), KHÔNG kiểm thành viên space hay sự tồn tại (item không có thì trả true).
 * Kiểm đủ (tồn tại + space + level) thì dùng loadVisibleWorkItem / assertWorkItemAccess.
 */
export async function canUserSeeWorkItem(workItemId: string, userId: string): Promise<boolean> {
  if (!isId(workItemId) || !isId(userId)) return false;
  const item = await db.workItem.findUnique({ where: { id: workItemId }, select: { securityLevelId: true } });
  if (!item) return true;
  if (!(await workViewAllowedIds([workItemId], userId)).has(workItemId)) return false;
  if (!item.securityLevelId) return true;
  const member = await db.securityLevelMember.findFirst({
    where: { securityLevelId: item.securityLevelId, userId },
    select: { id: true },
  });
  return member !== null;
}

/**
 * Bỏ các item có security level mà userId không thuộc, và item ngoài bảng quyền V6.3 của userId (OGS-174). 1–2 query cho cả lô.
 * KHÔNG lọc theo thành viên space.
 */
export async function filterVisibleWorkItems<T extends { id: string; securityLevelId?: string | null }>(
  items: T[],
  userId: string,
): Promise<T[]> {
  const byScope = await workViewAllowedIds(items.map((item) => item.id), userId);
  const inScope = items.filter((item) => byScope.has(item.id));
  const levelIds = [...new Set(inScope.map((item) => item.securityLevelId).filter((id): id is string => !!id))];
  if (levelIds.length === 0) return inScope;
  const memberships = await db.securityLevelMember.findMany({
    where: { userId, securityLevelId: { in: levelIds } },
    select: { securityLevelId: true },
  });
  const allowed = new Set(memberships.map((m) => m.securityLevelId));
  return inScope.filter((item) => !item.securityLevelId || allowed.has(item.securityLevelId));
}
