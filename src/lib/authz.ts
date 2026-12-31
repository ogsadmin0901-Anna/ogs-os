import "server-only";
import type { Prisma, SpaceMemberRole } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, isId } from "@/lib/ids";
import {
  decideSpaceAccess,
  effectiveSpacePermissions,
  getSpaceMembership,
  isSystemAdmin,
  resolveAccessLevel,
  spaceDeniedMessage,
  SPACE_FORBIDDEN,
  SPACE_NOT_FOUND,
  type AccessLevel,
  type AuthzSession,
  type SpaceActor,
  type SpaceMembership,
  type SpacePermission,
} from "@/lib/permissions";
import { decideOwnedAccess, isOwnedBy } from "@/lib/space-decision";
import { isAiCaller } from "@/lib/hr-fin/hr-fin-access";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { can } from "@/lib/rbac/can";
import { SPACE_CONFIG_ADMIN_PERMISSION } from "@/lib/spaces/space-config-model";
import { OWN_PERMISSION, resolveSpacePermission } from "@/lib/space-permissions";
import { allowedSpaceTypeWhere, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";
import { isCustomerReadOnly } from "@/lib/tasks/work-view-model";
import { isCeoCallerOf } from "@/lib/ceo-power-model";
import { CEO_ROLE_KEYS } from "@/lib/tasks/task-area-model";
import {
  assertCanEditWorkItem,
  loadVisibleWorkItem,
  WORK_ITEM_NOT_FOUND,
  workItemDeniedReason,
  type AccessibleWorkItem,
} from "@/lib/work-item-access";

// Điểm kiểm quyền DUY NHẤT cho dữ liệu thuộc space. Mọi server action đụng space / work item / subtask / sprint / release
// gọi 1 hàm ở đây ngay sau requireAuth(), trước khi đọc hay ghi. Server-only, KHÔNG "use server".
// Chính sách + công thức bảo vệ 1 action mới: docs/AUTHZ.md.
//
// Quy ước chung:
//  - `session` = object requireAuth() trả về (role đọc lại từ DB).
//  - Id từ client được assertId trước khi vào Prisma (chặn object filter).
//  - Không tồn tại và không được xem cho ra CÙNG 1 câu (không lộ dữ liệu nào có thật).
//  - Thiếu quyền ở mức `level` → ActionError với câu tiếng Việt (spaceDeniedMessage / workItemDeniedMessage).

export type {
  AccessLevel,
  AuthzSession,
  SpaceAccessLevel,
  SpaceMembership,
  SpacePermission,
  SpacePermissionKey,
} from "@/lib/permissions";
export {
  getSpaceMembership,
  isSystemAdmin,
  MANAGE_DENIED,
  SPACE_FORBIDDEN,
  SPACE_NOT_FOUND,
  spaceDeniedMessage,
  securityLevelWhere,
  userHasOwnedPermission,
  userHasPermission,
} from "@/lib/permissions";
export { isOwnedBy } from "@/lib/space-decision";
export {
  assertCanEditWorkItem,
  assertFinTaskWritable,
  assertOptionalSameSpaceFk,
  assertOptionalSpaceMemberUser,
  assertSameSpaceFk,
  assertSpaceMemberUser,
  loadVisibleWorkItem,
  readableWorkItemWhere,
  USER_NOT_SPACE_MEMBER,
  WORK_ITEM_NOT_FOUND,
  workItemDeniedMessage,
  workItemDeniedReason,
  type AccessibleWorkItem,
  type SameSpaceFkOptions,
  type SpaceScopedModel,
  type WorkItemFkOptions,
  type WorkItemOwnership,
} from "@/lib/work-item-access";
export { assertId, assertIdArray, assertOptionalId, isId } from "@/lib/ids";

export const SPRINT_NOT_FOUND = "Sprint không tồn tại hoặc bạn không có quyền truy cập";
export const RELEASE_NOT_FOUND = "Release không tồn tại hoặc bạn không có quyền truy cập";

// ---------- Space ----------

interface SpaceAccess {
  spaceId: string;
  spaceType: string;
  isAdmin: boolean;
  /** Vai trò trong space; null = ADMIN / CEO V6.3 không phải thành viên. */
  membership: SpaceMembership | null;
  /** OGS-374: người gọi là CEO V6.3 (người thật) — xem space + sửa / xoá Task, Project ở mọi space (ceo-power-model.ts). */
  ceo?: boolean;
}

/**
 * OGS-374: người gọi là CEO V6.3 bấm trên Web / app (vai CEO V6.3 — Admin không tự có; bot / agent / MCP không tính). Có quyền xem space +
 * sửa / xoá Task, Project ở MỌI space (src/lib/ceo-power-model.ts). Đồng bộ (đọc từ session.user.workScope) — khôi phục / trang Đã xoá
 * kiểm thêm cột v63_role ở src/lib/trash/trash-server.ts.
 */
export function isCeoCaller(session: AuthzSession): boolean {
  return isCeoCallerOf({ aiCaller: isAiCaller(), role: session.user.role, scope: session.user.workScope });
}

/**
 * null = không xem được (không phải thành viên / space không tồn tại / space loại Dự án mà người gọi thiếu quyền "Xem Dự án & Công
 * việc" — OGS-146, session.user.blockedSpaceTypes). 1–3 query.
 * OGS-148: agent / MCP (kể cả bot toàn quyền) không bao giờ vào được space HR & FIN — coi như không tồn tại.
 */
async function readableSpace(session: AuthzSession, spaceId: string): Promise<SpaceAccess | null> {
  const access = await readableSpaceOf(session, spaceId);
  return access && isAiCaller() && isHrFinSpaceType(access.spaceType) ? null : access;
}

async function readableSpaceOf(session: AuthzSession, spaceId: string): Promise<SpaceAccess | null> {
  const access = await readableSpaceByRole(session, spaceId);
  if (!isCeoCaller(session)) return access;
  if (access) return { ...access, ceo: true };
  // OGS-374: CEO V6.3 vào được mọi space có thật (kể cả HR & FIN, không là thành viên) — chỉ với quyền CEO_SPACE_POWER_KEYS.
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  return space ? { spaceId, spaceType: space.type, isAdmin: false, membership: null, ceo: true } : null;
}

async function readableSpaceByRole(session: AuthzSession, spaceId: string): Promise<SpaceAccess | null> {
  if (isSystemAdmin(session)) {
    const [space, membership] = await Promise.all([
      db.space.findUnique({ where: { id: spaceId }, select: { type: true } }),
      getSpaceMembership(spaceId, session.user.id),
    ]);
    return space ? { spaceId, spaceType: space.type, isAdmin: true, membership } : null;
  }
  const membership = await getSpaceMembership(spaceId, session.user.id);
  if (!membership || isSpaceTypeBlocked(session.user.blockedSpaceTypes, membership.spaceType)) return null;
  return { spaceId, spaceType: membership.spaceType, isAdmin: false, membership };
}

/**
 * OGS-146: điều kiện Prisma trên Space — bỏ loại space người gọi bị chặn (khu Dự án & Công việc khi thiếu quyền). Không bị chặn → {}.
 * Dùng cho truy vấn tự lọc thành viên (không qua readableSpaceWhere / listReadableSpaceIds): gộp bằng AND, không spread cạnh `type`.
 */
export function allowedSpaceWhere(session: AuthzSession): Prisma.SpaceWhereInput {
  return allowedSpaceTypeWhere(session.user.blockedSpaceTypes);
}

/** OGS-146: space loại `type` bị chặn với người gọi (khu Dự án & Công việc khi thiếu quyền). */
export function isSpaceTypeBlockedFor(session: AuthzSession, type: string | null | undefined): boolean {
  return isSpaceTypeBlocked(session.user.blockedSpaceTypes, type);
}

function actorOf(session: AuthzSession, access: SpaceAccess): SpaceActor {
  return {
    userId: session.user.id,
    spaceId: access.spaceId,
    isAdmin: access.isAdmin,
    membership: access.membership,
    // OGS-174: Finance chỉ đọc hồ sơ khách — mọi assertSpaceAccess(…, "customer.create" / edit / delete / import…) đều chặn.
    customerReadOnly: isCustomerReadOnly(session.user.workScope),
    ceoPower: access.ceo === true,
  };
}

/** Space xem được VÀ có quyền `level` — ngược lại ném `notFound` (không xem được) hoặc câu thiếu quyền. */
async function assertSpaceLevel(session: AuthzSession, spaceId: string, level: AccessLevel, notFound: string): Promise<void> {
  const access = await readableSpace(session, spaceId);
  if (!access) throw new ActionError(notFound);
  if (!decideSpaceAccess(actorOf(session, access), level)) throw new ActionError(spaceDeniedMessage(level));
}

/**
 * Người gọi được làm `level` trong space `spaceId`. Trả spaceId đã kiểm (dùng thẳng trong Prisma).
 * `level` = key quyền space ("issue.edit", "sprint.manage", "pipeline.manage"…) hoặc mức cũ:
 *  - read (= "space.view"): thành viên (mọi vai trò) hoặc ADMIN.
 *  - create / edit / delete (= "issue.create" / "issue.edit" / "issue.delete"), key scheme cũ ("edit_issue",
 *    "delete_customer" = "customer.delete"…): theo ma trận vai trò của thành viên.
 *  - manage (= "space.manage"): Owner, vai trò được cấp "Quản trị space", ADMIN.
 * Ở mức SPACE, edit / delete = quyền "của người khác" (Thành viên mặc định KHÔNG có). Thao tác trên 1 đối tượng có chủ
 * (việc, bug, test case, feedback…) phải kiểm theo đối tượng: assertWorkItemAccess / assertOwnedSpaceAccess.
 * Lỗi: id không hợp lệ → "spaceId không hợp lệ"; không phải thành viên HOẶC space không tồn tại → SPACE_FORBIDDEN
 * (ADMIN: SPACE_NOT_FOUND); thành viên thiếu quyền → spaceDeniedMessage(level).
 */
export async function assertSpaceAccess(session: AuthzSession, spaceId: unknown, level: AccessLevel = "read"): Promise<string> {
  const id = assertId(spaceId, "spaceId");
  await assertSpaceLevel(session, id, level, isSystemAdmin(session) ? SPACE_NOT_FOUND : SPACE_FORBIDDEN);
  return id;
}

/** Như assertSpaceAccess nhưng trả boolean, không throw (cờ UI, lọc danh sách). Id không hợp lệ → false. */
export async function canAccessSpace(session: AuthzSession, spaceId: unknown, level: AccessLevel = "read"): Promise<boolean> {
  if (!isId(spaceId)) return false;
  const access = await readableSpace(session, spaceId);
  return access !== null && decideSpaceAccess(actorOf(session, access), level);
}

export interface SpaceAccessInfo {
  spaceId: string;
  spaceType: string;
  isAdmin: boolean;
  /** Enum cũ trong space; null = ADMIN không phải thành viên. */
  role: SpaceMemberRole | null;
  /** Vai trò trong space (owner | manager | member | viewer | slug tuỳ chỉnh); null = ADMIN không phải thành viên. */
  roleKey: string | null;
  roleName: string | null;
  isOwner: boolean;
  /** Quyền hiệu lực (ADMIN = mọi quyền áp cho loại space) — để ẩn / khoá nút. */
  permissions: SpacePermission[];
  canCreate: boolean;
  /** "Sửa việc của người khác" ("issue.edit") — sửa MỌI việc. Việc của mình: canEditOwn. */
  canEdit: boolean;
  /** "Xoá việc của người khác" ("issue.delete") — xoá MỌI việc. Việc của mình: canDeleteOwn. */
  canDelete: boolean;
  /** Sửa việc của mình ("issue.edit_own" — có sẵn khi canEdit). Việc cụ thể: kiểm thêm người tạo / được giao. */
  canEditOwn: boolean;
  /** Xoá việc của mình ("issue.delete_own" — có sẵn khi canDelete). */
  canDeleteOwn: boolean;
  /** Quyết định ở Discovery ("issue.decide"). */
  canDecide: boolean;
  canManage: boolean;
}

/** Quyền của người gọi trong space (cho cờ UI) — ném như assertSpaceAccess(read) khi không xem được. 1–3 query. */
export async function getSpaceAccess(session: AuthzSession, spaceId: unknown): Promise<SpaceAccessInfo> {
  const id = assertId(spaceId, "spaceId");
  const access = await readableSpace(session, id);
  if (!access) throw new ActionError(isSystemAdmin(session) ? SPACE_NOT_FOUND : SPACE_FORBIDDEN);
  return accessInfo(session, id, access);
}

function accessInfo(session: AuthzSession, id: string, access: SpaceAccess): SpaceAccessInfo {
  const actor = actorOf(session, access);
  const { membership } = access;
  return {
    spaceId: id,
    spaceType: access.spaceType,
    isAdmin: access.isAdmin,
    role: membership?.role ?? null,
    roleKey: membership?.roleKey ?? null,
    roleName: membership?.roleName ?? null,
    isOwner: membership?.isOwner ?? false,
    permissions: effectiveSpacePermissions(actor, access.spaceType),
    canCreate: decideSpaceAccess(actor, "issue.create"),
    canEdit: decideSpaceAccess(actor, "issue.edit"),
    canDelete: decideSpaceAccess(actor, "issue.delete"),
    canEditOwn: decideSpaceAccess(actor, "issue.edit_own"),
    canDeleteOwn: decideSpaceAccess(actor, "issue.delete_own"),
    canDecide: decideSpaceAccess(actor, "issue.decide"),
    canManage: decideSpaceAccess(actor, "space.manage"),
  };
}

// ---------- OGS-238: cấu hình space từ Hệ thống → Không gian ----------

/**
 * CEO / Admin hệ thống (người thật — không phải agent / MCP / tài khoản hệ thống): quản lý cấu hình + thành viên & vai trò của MỌI
 * space, kể cả space mình không là thành viên (Hệ thống → Không gian). Cùng quyền với tab Quyền theo vai trò ("modulemap.view").
 * KHÔNG mở quyền xem việc: chỉ các hàm *SpaceConfig* dưới đây dùng cờ này; assertSpaceAccess / readableWorkItemWhere giữ nguyên.
 */
export async function isSpaceConfigAdmin(session: AuthzSession): Promise<boolean> {
  if (isAiCaller() || session.user.role === "SYSTEM") return false;
  if (isSystemAdmin(session)) return true;
  return can(session.user.id, SPACE_CONFIG_ADMIN_PERMISSION);
}

// ---------- OGS-429: sửa mẫu quy trình (/ceo/process-templates) ----------

/**
 * Sửa mẫu quy trình E-commerce (Sửa, Lưu, Dùng bản mới từ phát hành): CEO (vai CEO V6.3) hoặc Admin — cùng nhóm người xem mẫu
 * (opsActorOf). Agent / MCP / tài khoản hệ thống không sửa được.
 */
export async function canEditProcessTemplates(session: AuthzSession): Promise<boolean> {
  if (isAiCaller() || session.user.role === "SYSTEM") return false;
  if (isSystemAdmin(session)) return true;
  const rows = await db.userRoleAssignment.findMany({ where: { userId: session.user.id }, select: { role: { select: { key: true, isAdmin: true } } } });
  return rows.some((r) => r.role.isAdmin || CEO_ROLE_KEYS.includes(r.role.key));
}

/** Như canEditProcessTemplates nhưng ném ActionError(message) — server action gọi ngay sau requireAuth (kể cả khi gọi thẳng). */
export async function assertProcessTemplateEditor(session: AuthzSession, message: string): Promise<void> {
  if (!(await canEditProcessTemplates(session))) throw new ActionError(message);
}

/** Space xem được (như readableSpace) hoặc — với CEO / Admin — mọi space có thật, coi như Admin trong phần cấu hình. */
async function configSpace(session: AuthzSession, spaceId: string): Promise<SpaceAccess | null> {
  const access = await readableSpace(session, spaceId);
  if (access?.isAdmin || !(await isSpaceConfigAdmin(session))) return access;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  if (!space) return null;
  return { spaceId, spaceType: space.type, isAdmin: true, membership: access?.membership ?? (await getSpaceMembership(spaceId, session.user.id)) };
}

/**
 * Như assertSpaceAccess nhưng CHỈ cho phần cấu hình space (cài đặt, loại việc, trường, bố cục, menu, Enterprise, vai trò, thành viên):
 * CEO / Admin hệ thống qua ở mọi space (OGS-238). Mặc định "manage". KHÔNG dùng cho dữ liệu việc / khách / deal.
 */
export async function assertSpaceConfigAccess(session: AuthzSession, spaceId: unknown, level: AccessLevel = "manage"): Promise<string> {
  const id = assertId(spaceId, "spaceId");
  const access = await configSpace(session, id);
  if (!access) throw new ActionError(isSystemAdmin(session) ? SPACE_NOT_FOUND : SPACE_FORBIDDEN);
  if (!decideSpaceAccess(actorOf(session, access), level)) throw new ActionError(spaceDeniedMessage(level));
  return id;
}

/** Như canAccessSpace (mặc định "read") nhưng cho phần cấu hình space — CEO / Admin hệ thống qua ở mọi space (OGS-238). */
export async function canAccessSpaceConfig(session: AuthzSession, spaceId: unknown, level: AccessLevel = "read"): Promise<boolean> {
  if (!isId(spaceId)) return false;
  const access = await configSpace(session, spaceId);
  return access !== null && decideSpaceAccess(actorOf(session, access), level);
}

/** Như getSpaceAccess nhưng cho trang cài đặt space — CEO / Admin hệ thống = quyền Admin ở mọi space (OGS-238). */
export async function getSpaceConfigAccess(session: AuthzSession, spaceId: unknown): Promise<SpaceAccessInfo> {
  const id = assertId(spaceId, "spaceId");
  const access = await configSpace(session, id);
  if (!access) throw new ActionError(isSystemAdmin(session) ? SPACE_NOT_FOUND : SPACE_FORBIDDEN);
  return accessInfo(session, id, access);
}

// ---------- Đối tượng có chủ: "của mình" / "của người khác" (2026-10-23) ----------

/**
 * Người tạo / được giao / phụ trách của 1 đối tượng (bug: reporter + assignee; test case, feedback: createdBy +
 * assignee…). Giá trị null / undefined bị bỏ qua. Work item dùng thẳng assertWorkItemAccess (đã nạp cột chủ).
 */
export type OwnerIds = readonly (string | null | undefined)[];

/** Câu báo khi thao tác HÀNG LOẠT đụng việc của người khác mà người gọi chỉ có quyền "của mình". */
export const OTHERS_ITEMS_DENIED =
  "Bạn chỉ thao tác được trên việc của mình (mình tạo hoặc được giao) — trong danh sách có việc của người khác";

function ownedDecision(session: AuthzSession, access: SpaceAccess, level: AccessLevel, owners: OwnerIds): boolean {
  return decideOwnedAccess(actorOf(session, access), level, isOwnedBy(session.user.id, ...owners));
}

/**
 * Như assertSpaceAccess, cho 1 đối tượng CÓ CHỦ trong space (bug, test case, feedback…): `level` có cặp "của mình"
 * (OWN_PERMISSION: edit / delete / "issue.edit"…) → qua khi có quyền "của người khác", hoặc quyền "của mình" VÀ người
 * gọi nằm trong `owners`. Level khác → đúng như assertSpaceAccess. Lỗi như assertSpaceAccess. Trả spaceId đã kiểm.
 */
export async function assertOwnedSpaceAccess(
  session: AuthzSession,
  spaceId: unknown,
  level: AccessLevel,
  owners: OwnerIds,
): Promise<string> {
  const id = assertId(spaceId, "spaceId");
  const access = await readableSpace(session, id);
  if (!access) throw new ActionError(isSystemAdmin(session) ? SPACE_NOT_FOUND : SPACE_FORBIDDEN);
  if (!ownedDecision(session, access, level, owners)) throw new ActionError(spaceDeniedMessage(level));
  return id;
}

/** Như assertOwnedSpaceAccess nhưng trả boolean, không throw. Id không hợp lệ / không xem được → false. */
export async function canAccessOwned(
  session: AuthzSession,
  spaceId: unknown,
  level: AccessLevel,
  owners: OwnerIds,
): Promise<boolean> {
  if (!isId(spaceId)) return false;
  const access = await readableSpace(session, spaceId);
  return access !== null && ownedDecision(session, access, level, owners);
}

/**
 * Hàng loạt trên nhiều đối tượng có chủ của CÙNG 1 space (bulk status / sprint…): có quyền "của người khác" là qua;
 * không thì cần quyền "của mình" VÀ mọi đối tượng là của mình — có cái của người khác → ActionError(OTHERS_ITEMS_DENIED).
 * Không có cả quyền "của mình" → câu thiếu quyền của `level`. Không xem được space → như assertSpaceAccess.
 */
export async function assertOwnedBulkAccess(
  session: AuthzSession,
  spaceId: string,
  level: AccessLevel,
  ownersOfEach: readonly OwnerIds[],
): Promise<void> {
  const access = await readableSpace(session, spaceId);
  if (!access) throw new ActionError(isSystemAdmin(session) ? SPACE_NOT_FOUND : SPACE_FORBIDDEN);
  const actor = actorOf(session, access);
  if (decideSpaceAccess(actor, level)) return;
  const own = OWN_PERMISSION[resolveSpacePermission(level)];
  if (!own || !decideSpaceAccess(actor, own)) throw new ActionError(spaceDeniedMessage(level));
  if (!ownersOfEach.every((owners) => isOwnedBy(session.user.id, ...owners))) throw new ActionError(OTHERS_ITEMS_DENIED);
}

// ---------- Truy vấn nhiều space (danh sách toàn cục) ----------

/**
 * Id các space người gọi được đọc (bỏ space loại bị chặn — OGS-146). ADMIN → "ALL" (không giới hạn).
 * Agent / MCP: luôn là danh sách, không gồm space HR & FIN (OGS-148).
 */
export async function listReadableSpaceIds(session: AuthzSession): Promise<string[] | "ALL"> {
  const ai = isAiCaller();
  if (isSystemAdmin(session)) {
    if (!ai) return "ALL";
    const rows = await db.space.findMany({ where: { type: { not: "HR_FIN" } }, select: { id: true } });
    return rows.map((row) => row.id);
  }
  const blocked = session.user.blockedSpaceTypes;
  const spaceFilters: Prisma.SpaceWhereInput[] = [
    ...(blocked?.length ? [allowedSpaceTypeWhere(blocked)] : []),
    ...(ai ? [{ type: { not: "HR_FIN" as const } }] : []),
  ];
  const rows = await db.spaceMember.findMany({
    where: { userId: session.user.id, ...(spaceFilters.length ? { space: { AND: spaceFilters } } : {}) },
    select: { spaceId: true },
  });
  return rows.map((row) => row.spaceId);
}

/**
 * Điều kiện Prisma cho model có quan hệ `space` (Sprint, Release, Bug, TestCase, SpaceSheet, PlanSpace…):
 * ADMIN → {} (mọi dòng), người khác → `{ AND: [{ space: <mình là thành viên, loại không bị chặn — OGS-146> }] }` (dòng không có
 * space bị loại). Dạng AND nên spread cạnh `space` / `OR` của người gọi không ghi đè được; vẫn nên gộp bằng `{ AND: [this, filter] }`.
 * Work item: dùng readableWorkItemWhere.
 */
export function readableSpaceWhere(session: AuthzSession): { AND?: Array<{ space: Prisma.SpaceWhereInput }> } {
  // OGS-148: agent / MCP không thấy dữ liệu của space HR & FIN.
  const ai: Array<{ space: Prisma.SpaceWhereInput }> = isAiCaller() ? [{ space: { type: { not: "HR_FIN" } } }] : [];
  if (isSystemAdmin(session)) return ai.length ? { AND: ai } : {};
  return { AND: [{ space: { members: { some: { userId: session.user.id } }, ...allowedSpaceWhere(session) } }, ...ai] };
}

// ---------- Work item / subtask ----------

/**
 * Nạp work item và kiểm quyền `level` (mặc định read). Trả AccessibleWorkItem.
 *  - read: xem được (security level + thành viên space; item không thuộc space → chỉ ADMIN).
 *  - create / edit / delete / key quyền: theo vai trò của người gọi trong space chứa item; manage: "space.manage".
 *    edit / delete: quyền "của người khác" (issue.edit / issue.delete), HOẶC quyền "của mình" (issue.edit_own /
 *    issue.delete_own) khi người gọi là reporter / assignee / owner của item (workItemDeniedReason).
 * Lỗi: không có / không xem được → WORK_ITEM_NOT_FOUND; thiếu quyền → workItemDeniedMessage(level)
 * (vd "Bạn không có quyền sửa mục này", "Bạn không có quyền xoá mục này").
 */
export async function assertWorkItemAccess(
  session: AuthzSession,
  workItemId: unknown,
  level: AccessLevel = "read",
): Promise<AccessibleWorkItem> {
  const item = await loadVisibleWorkItem(session, workItemId);
  if (resolveAccessLevel(level).kind !== "read") await assertCanEditWorkItem(session, item, level);
  return item;
}

const SUBTASK_ACCESS_SELECT = {
  id: true,
  title: true,
  workItemId: true,
  assigneeId: true,
  reporterId: true,
  managerId: true,
  status: true,
} satisfies Prisma.SubtaskSelect;
export type AccessibleSubtask = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_ACCESS_SELECT }>;

/** Subtask là checklist của item cha: tạo / sửa / xoá subtask đều cần quyền SỬA item cha. */
function subtaskParentLevel(level: AccessLevel): AccessLevel {
  const kind = resolveAccessLevel(level).kind;
  return kind === "permission" ? "edit" : kind;
}

/**
 * Subtask theo item cha: cùng space + security level của cha. read = xem được cha; create / edit / delete (mọi key
 * quyền khác) = quyền edit của cha; manage = "space.manage". "Của mình" (issue.edit_own): subtask mình tạo / được giao,
 * HOẶC item cha là của mình. Tạo subtask mới: assertWorkItemAccess(session, parentId, "edit") (theo chủ của item cha).
 * Lỗi: không có / cha không xem được → WORK_ITEM_NOT_FOUND; thiếu quyền → "Bạn không có quyền sửa mục này".
 */
export async function assertSubtaskAccess(
  session: AuthzSession,
  subtaskId: unknown,
  level: AccessLevel = "read",
): Promise<{ subtask: AccessibleSubtask; workItem: AccessibleWorkItem }> {
  const id = assertId(subtaskId, "Mã subtask");
  const subtask = await db.subtask.findUnique({ where: { id }, select: SUBTASK_ACCESS_SELECT });
  if (!subtask) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const workItem = await loadVisibleWorkItem(session, subtask.workItemId);
  const parentLevel = subtaskParentLevel(level);
  if (parentLevel === "read") return { subtask, workItem };
  // Cha của mình (hoặc có quyền "của người khác") → qua; không thì subtask phải do mình tạo / được giao.
  const parentDenied = await workItemDeniedReason(session, workItem, parentLevel);
  if (parentDenied) {
    const ownSubtask = { spaceId: workItem.spaceId, reporterId: subtask.reporterId, assigneeId: subtask.assigneeId, area: workItem.area };
    await assertCanEditWorkItem(session, ownSubtask, parentLevel);
  }
  return { subtask, workItem };
}

// ---------- Sprint / release ----------

const SPRINT_ACCESS_SELECT = { id: true, name: true, spaceId: true, status: true } satisfies Prisma.SprintSelect;
export type AccessibleSprint = Prisma.SprintGetPayload<{ select: typeof SPRINT_ACCESS_SELECT }>;

const RELEASE_ACCESS_SELECT = { id: true, name: true, spaceId: true, status: true } satisfies Prisma.ReleaseSelect;
export type AccessibleRelease = Prisma.ReleaseGetPayload<{ select: typeof RELEASE_ACCESS_SELECT }>;

/**
 * Nạp sprint và kiểm `level` trên space của nó (create / edit / start / complete = "edit", xoá = "delete").
 * Không có / không phải thành viên → SPRINT_NOT_FOUND (cùng 1 câu); thiếu quyền → spaceDeniedMessage(level).
 * Đưa item vào sprint: thêm assertSameSpaceFk(item.spaceId, "sprint", sprintId).
 */
export async function assertSprintAccess(
  session: AuthzSession,
  sprintId: unknown,
  level: AccessLevel = "read",
): Promise<AccessibleSprint> {
  const id = assertId(sprintId, "Mã sprint");
  const sprint = await db.sprint.findUnique({ where: { id }, select: SPRINT_ACCESS_SELECT });
  if (!sprint) throw new ActionError(SPRINT_NOT_FOUND);
  await assertSpaceLevel(session, sprint.spaceId, level, SPRINT_NOT_FOUND);
  return sprint;
}

/** Như assertSprintAccess cho release (RELEASE_NOT_FOUND). Gán item vào release: thêm assertSameSpaceFk(…, "release", id). */
export async function assertReleaseAccess(
  session: AuthzSession,
  releaseId: unknown,
  level: AccessLevel = "read",
): Promise<AccessibleRelease> {
  const id = assertId(releaseId, "Mã release");
  const release = await db.release.findUnique({ where: { id }, select: RELEASE_ACCESS_SELECT });
  if (!release) throw new ActionError(RELEASE_NOT_FOUND);
  await assertSpaceLevel(session, release.spaceId, level, RELEASE_NOT_FOUND);
  return release;
}
