"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { invalidateCache } from "@/lib/cache";
import { parseInput } from "@/lib/validations/goal";
import { requireSpaceAccess } from "@/lib/space-access";
import { assertId, getSpaceMembership, isSystemAdmin, type AuthzSession } from "@/lib/authz";
import { fallbackRoleKey } from "@/lib/permissions";
import {
  applicableSpacePermissions,
  LOCKED_SPACE_PERMISSIONS,
  MEMBER_ROLE_KEY,
  normalizeRolePermissions,
  OWNER_ROLE_KEY,
  spacePermissionCatalog,
  uniqueSpaceRoleKey,
  type SpacePermission,
  type SpacePermissionGroup,
} from "@/lib/space-permissions";
import {
  assertNotLastOwner,
  ensureSpaceRoles,
  enumRoleFor,
  requireSpaceRole,
  SPACE_ROLE_SELECT,
  type SpaceRoleRow,
} from "@/lib/space-roles";

// Vai trò & phân quyền TRONG SPACE (docs/SPACE-ROLES.md). Mọi action cần quyền "space.manage" (Owner, vai trò được cấp
// "Quản trị space", global ADMIN). Gán / gỡ vai trò Owner: chỉ Owner của space hoặc global ADMIN. Space phải luôn còn
// ít nhất 1 Owner. Lỗi nghiệp vụ = ActionError (câu tiếng Việt, client đọc bằng actionErrorMessage).

const MAX_CUSTOM_ROLES = 30;
const ROLE_NAME_MAX = 60;
const ROLE_KEY_MAX = 50;
const OWNER_ONLY = "Chỉ Owner của space hoặc Admin mới gán / gỡ vai trò Owner";

const roleKeySchema = z.string().trim().min(1, "Thiếu vai trò").max(ROLE_KEY_MAX, "Vai trò không hợp lệ");
const roleNameSchema = z
  .string()
  .trim()
  .min(1, "Tên vai trò bắt buộc")
  .max(ROLE_NAME_MAX, `Tên vai trò tối đa ${ROLE_NAME_MAX} ký tự`);
const permissionsSchema = z.array(z.string().max(100)).max(200, "Quá nhiều quyền");

// ---------- Kiểu trả về (UI dùng) ----------

export interface SpaceRoleView {
  id: string;
  /** owner | manager | member | viewer (dựng sẵn) hoặc slug vai trò tuỳ chỉnh — dùng làm `roleKey` cho các action. */
  key: string;
  name: string;
  builtIn: boolean;
  /** Owner: luôn có mọi quyền, ma trận không sửa được. */
  locked: boolean;
  /** Chỉ vai trò tuỳ chỉnh đổi tên / xoá được. */
  custom: boolean;
  /** Quyền của vai trò (Owner = mọi quyền áp cho loại space). Luôn có các quyền `locked` của catalog ("space.view"). */
  permissions: SpacePermission[];
  memberCount: number;
  sortOrder: number;
}

export interface SpaceRoleMemberView {
  userId: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  roleKey: string;
  roleName: string;
  /** false = chưa gán vai trò trong DB (đang theo enum cũ: OWNER → owner, MEMBER → member). */
  assigned: boolean;
  isOwner: boolean;
}

export interface SpacePermissionSettings {
  space: { id: string; name: string; key: string; type: string };
  /** Nhóm quyền áp cho loại space này (CRM có thêm "CRM" + "Bán hàng"). */
  catalog: SpacePermissionGroup[];
  /** Quyền luôn bật (không tắt được trên ma trận). */
  lockedPermissions: SpacePermission[];
  roles: SpaceRoleView[];
  members: SpaceRoleMemberView[];
  viewer: { userId: string; isAdmin: boolean; isOwner: boolean; canAssignOwner: boolean };
}

// ---------- Helper nội bộ (không export: file "use server" chỉ export action) ----------

async function spaceInfo(spaceId: string) {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { id: true, name: true, key: true, type: true } });
  if (!space) throw new ActionError("Space không tồn tại");
  return space;
}

function toRoleView(role: SpaceRoleRow, spaceType: string, memberCount: number): SpaceRoleView {
  const locked = role.key === OWNER_ROLE_KEY;
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    builtIn: role.builtIn,
    locked,
    custom: !role.builtIn,
    permissions: locked ? applicableSpacePermissions(spaceType) : normalizeRolePermissions(role.permissions, spaceType),
    memberCount,
    sortOrder: role.sortOrder,
  };
}

/** Người gọi có được gán / gỡ vai trò Owner: Owner của space hoặc global ADMIN. */
async function canAssignOwner(session: AuthzSession, spaceId: string): Promise<boolean> {
  if (isSystemAdmin(session)) return true;
  return (await getSpaceMembership(spaceId, session.user.id))?.isOwner ?? false;
}

function changed(spaceId: string): void {
  invalidateCache(`spaceMembers:${spaceId}`);
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

function uniqueRoleKey(name: string, taken: ReadonlySet<string>): string {
  const key = uniqueSpaceRoleKey(name, taken);
  if (!key) throw new ActionError("Không tạo được mã vai trò — đổi tên khác");
  return key;
}

function assertUniqueName(roles: readonly SpaceRoleRow[], name: string, exceptKey?: string): void {
  const lower = name.toLocaleLowerCase("vi");
  if (roles.some((role) => role.key !== exceptKey && role.name.toLocaleLowerCase("vi") === lower)) {
    throw new ActionError(`Space đã có vai trò "${name}"`);
  }
}

/** Danh sách quyền client gửi: mọi key phải là quyền áp cho loại space (key lạ → báo lỗi, không lặng lẽ bỏ). */
function parsePermissions(input: unknown, spaceType: string): SpacePermission[] {
  const keys = parseInput(permissionsSchema, input);
  const applicable = new Set<string>(applicableSpacePermissions(spaceType));
  const bad = keys.find((key) => !applicable.has(key));
  if (bad) throw new ActionError(`Quyền không hợp lệ cho space này: ${bad.slice(0, 60)}`);
  return normalizeRolePermissions(keys, spaceType);
}

async function memberCounts(spaceId: string, roles: readonly SpaceRoleRow[]): Promise<Map<string, number>> {
  const members = await db.spaceMember.findMany({
    where: { spaceId },
    select: { role: true, spaceRole: { select: { key: true } } },
  });
  const counts = new Map<string, number>(roles.map((role) => [role.key, 0]));
  for (const member of members) {
    const key = member.spaceRole?.key ?? fallbackRoleKey(member.role);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// ---------- Actions ----------

/** Dữ liệu trang "Vai trò & phân quyền" của space: catalog quyền theo loại space, vai trò + ma trận, thành viên + vai trò. */
export async function getSpacePermissionSettings(spaceId: string): Promise<SpacePermissionSettings> {
  const session = await requireSpaceAccess(spaceId, "space.manage");
  const space = await spaceInfo(spaceId);
  const roles = await ensureSpaceRoles(space.id);
  const roleByKey = new Map(roles.map((role) => [role.key, role]));
  const [members, viewerIsOwner] = await Promise.all([
    db.spaceMember.findMany({
      where: { spaceId: space.id },
      select: {
        role: true,
        spaceRole: { select: { key: true } },
        user: { select: { id: true, name: true, username: true, avatarUrl: true } },
      },
      orderBy: { user: { name: "asc" } },
    }),
    canAssignOwner(session, space.id),
  ]);
  const counts = new Map<string, number>(roles.map((role) => [role.key, 0]));
  const memberViews = members.map((member): SpaceRoleMemberView => {
    const roleKey = member.spaceRole?.key ?? fallbackRoleKey(member.role);
    counts.set(roleKey, (counts.get(roleKey) ?? 0) + 1);
    return {
      userId: member.user.id,
      name: member.user.name,
      username: member.user.username,
      avatarUrl: member.user.avatarUrl,
      roleKey,
      roleName: roleByKey.get(roleKey)?.name ?? roleKey,
      assigned: member.spaceRole !== null,
      isOwner: roleKey === OWNER_ROLE_KEY,
    };
  });
  const isAdmin = isSystemAdmin(session);
  return {
    space,
    catalog: spacePermissionCatalog(space.type),
    lockedPermissions: [...LOCKED_SPACE_PERMISSIONS],
    roles: roles.map((role) => toRoleView(role, space.type, counts.get(role.key) ?? 0)),
    members: memberViews,
    viewer: {
      userId: session.user.id,
      isAdmin,
      isOwner: memberViews.some((m) => m.userId === session.user.id && m.isOwner),
      canAssignOwner: viewerIsOwner,
    },
  };
}

/**
 * Đặt lại toàn bộ quyền của 1 vai trò (ma trận 1 hàng). Owner không sửa được (luôn mọi quyền). Key phải thuộc catalog
 * của loại space; quyền `locked` ("space.view") luôn được thêm.
 */
export async function updateRolePermissions(spaceId: string, roleKey: string, permissions: string[]): Promise<SpaceRoleView> {
  await requireSpaceAccess(spaceId, "space.manage");
  const key = parseInput(roleKeySchema, roleKey);
  const space = await spaceInfo(spaceId);
  const role = await requireSpaceRole(space.id, key);
  if (role.key === OWNER_ROLE_KEY) throw new ActionError("Vai trò Owner luôn có mọi quyền — không sửa được");
  const next = parsePermissions(permissions, space.type);
  const updated = await db.spaceRole.update({ where: { id: role.id }, data: { permissions: next }, select: SPACE_ROLE_SELECT });
  const counts = await memberCounts(space.id, [updated]);
  changed(space.id);
  return toRoleView(updated, space.type, counts.get(updated.key) ?? 0);
}

/**
 * Tạo vai trò tuỳ chỉnh (vd "Kế toán", "Thủ kho"). `copyFrom` = key vai trò để chép ma trận (bỏ trống = chỉ quyền xem).
 * Tên không trùng (không phân biệt hoa thường) trong space; tối đa 30 vai trò tuỳ chỉnh.
 */
export async function createSpaceRole(spaceId: string, name: string, copyFrom?: string | null): Promise<SpaceRoleView> {
  await requireSpaceAccess(spaceId, "space.manage");
  const roleName = parseInput(roleNameSchema, name);
  const source = copyFrom == null || copyFrom === "" ? null : parseInput(roleKeySchema, copyFrom);
  const space = await spaceInfo(spaceId);
  const roles = await ensureSpaceRoles(space.id);
  if (roles.filter((role) => !role.builtIn).length >= MAX_CUSTOM_ROLES) {
    throw new ActionError(`Mỗi space tối đa ${MAX_CUSTOM_ROLES} vai trò tuỳ chỉnh`);
  }
  assertUniqueName(roles, roleName);
  let permissions: SpacePermission[] = normalizeRolePermissions([], space.type);
  if (source) {
    const from = roles.find((role) => role.key === source);
    if (!from) throw new ActionError("Vai trò để sao chép không tồn tại");
    permissions = from.key === OWNER_ROLE_KEY ? applicableSpacePermissions(space.type) : normalizeRolePermissions(from.permissions, space.type);
  }
  const created = await db.spaceRole
    .create({
      data: {
        spaceId: space.id,
        key: uniqueRoleKey(roleName, new Set(roles.map((role) => role.key))),
        name: roleName,
        builtIn: false,
        permissions,
        sortOrder: Math.max(0, ...roles.map((role) => role.sortOrder)) + 1,
      },
      select: SPACE_ROLE_SELECT,
    })
    .catch((err: unknown) => {
      if (typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2002") {
        throw new ActionError("Vai trò vừa được tạo ở nơi khác — tải lại trang rồi thử lại");
      }
      throw err;
    });
  changed(space.id);
  return toRoleView(created, space.type, 0);
}

/** Đổi tên vai trò tuỳ chỉnh (vai trò dựng sẵn giữ tên). Key không đổi. */
export async function renameSpaceRole(spaceId: string, roleKey: string, name: string): Promise<SpaceRoleView> {
  await requireSpaceAccess(spaceId, "space.manage");
  const key = parseInput(roleKeySchema, roleKey);
  const roleName = parseInput(roleNameSchema, name);
  const space = await spaceInfo(spaceId);
  const roles = await ensureSpaceRoles(space.id);
  const role = roles.find((r) => r.key === key);
  if (!role) throw new ActionError("Vai trò không tồn tại trong space này");
  if (role.builtIn) throw new ActionError("Không đổi tên được vai trò dựng sẵn");
  assertUniqueName(roles, roleName, role.key);
  const updated = await db.spaceRole.update({ where: { id: role.id }, data: { name: roleName }, select: SPACE_ROLE_SELECT });
  const counts = await memberCounts(space.id, [updated]);
  changed(space.id);
  return toRoleView(updated, space.type, counts.get(updated.key) ?? 0);
}

/** Xoá vai trò tuỳ chỉnh. Thành viên đang giữ vai trò đó chuyển về "Thành viên". Trả số người bị chuyển. */
export async function deleteSpaceRole(spaceId: string, roleKey: string): Promise<{ reassigned: number }> {
  await requireSpaceAccess(spaceId, "space.manage");
  const key = parseInput(roleKeySchema, roleKey);
  const space = await spaceInfo(spaceId);
  const roles = await ensureSpaceRoles(space.id);
  const role = roles.find((r) => r.key === key);
  if (!role) throw new ActionError("Vai trò không tồn tại trong space này");
  if (role.builtIn) throw new ActionError("Không xoá được vai trò dựng sẵn");
  const member = roles.find((r) => r.key === MEMBER_ROLE_KEY);
  if (!member) throw new ActionError("Space thiếu vai trò Thành viên");
  const reassigned = await db.$transaction(async (tx) => {
    const { count } = await tx.spaceMember.updateMany({
      where: { spaceId: space.id, spaceRoleId: role.id },
      data: { spaceRoleId: member.id, role: "MEMBER" },
    });
    await tx.spaceRole.delete({ where: { id: role.id } });
    return count;
  });
  changed(space.id);
  return { reassigned };
}

/**
 * Đổi vai trò của 1 thành viên. Gán hoặc gỡ vai trò Owner: chỉ Owner của space / global ADMIN. Không hạ được Owner
 * cuối cùng. Enum cũ đồng bộ theo (Owner → OWNER, còn lại MEMBER).
 */
export async function setMemberRole(spaceId: string, userId: string, roleKey: string): Promise<SpaceRoleMemberView> {
  const session = await requireSpaceAccess(spaceId, "space.manage");
  const uid = assertId(userId, "Người dùng");
  const key = parseInput(roleKeySchema, roleKey);
  const space = await spaceInfo(spaceId);
  const role = await requireSpaceRole(space.id, key);
  const member = await db.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: space.id, userId: uid } },
    select: {
      id: true,
      role: true,
      spaceRole: { select: { key: true } },
      user: { select: { id: true, name: true, username: true, avatarUrl: true } },
    },
  });
  if (!member) throw new ActionError("Người dùng không phải thành viên của space này");
  const currentKey = member.spaceRole?.key ?? fallbackRoleKey(member.role);
  const touchesOwner = role.key === OWNER_ROLE_KEY || currentKey === OWNER_ROLE_KEY;
  if (touchesOwner && currentKey !== role.key && !(await canAssignOwner(session, space.id))) throw new ActionError(OWNER_ONLY);

  await db.$transaction(async (tx) => {
    if (currentKey === OWNER_ROLE_KEY && role.key !== OWNER_ROLE_KEY) await assertNotLastOwner(space.id, uid, tx);
    await tx.spaceMember.update({ where: { id: member.id }, data: { spaceRoleId: role.id, role: enumRoleFor(role.key) } });
  });
  changed(space.id);
  return {
    userId: member.user.id,
    name: member.user.name,
    username: member.user.username,
    avatarUrl: member.user.avatarUrl,
    roleKey: role.key,
    roleName: role.name,
    assigned: true,
    isOwner: role.key === OWNER_ROLE_KEY,
  };
}

/**
 * Thêm thành viên với vai trò `roleKey` (đã là thành viên → đổi vai trò như setMemberRole). Vai trò Owner: chỉ Owner /
 * ADMIN. Người dùng phải tồn tại và chưa bị khoá.
 */
export async function addSpaceMemberWithRole(spaceId: string, userId: string, roleKey: string = MEMBER_ROLE_KEY): Promise<SpaceRoleMemberView> {
  const session = await requireSpaceAccess(spaceId, "space.manage");
  const uid = assertId(userId, "Người dùng");
  const key = parseInput(roleKeySchema, roleKey);
  const space = await spaceInfo(spaceId);
  const existing = await db.spaceMember.findUnique({ where: { spaceId_userId: { spaceId: space.id, userId: uid } }, select: { id: true } });
  if (existing) return setMemberRole(space.id, uid, key);
  const role = await requireSpaceRole(space.id, key);
  if (role.key === OWNER_ROLE_KEY && !(await canAssignOwner(session, space.id))) throw new ActionError(OWNER_ONLY);
  const user = await db.user.findUnique({ where: { id: uid }, select: { id: true, name: true, username: true, avatarUrl: true, locked: true } });
  if (!user || user.locked) throw new ActionError("Người dùng không tồn tại hoặc đã bị khoá");
  await db.spaceMember
    .create({ data: { spaceId: space.id, userId: uid, role: enumRoleFor(role.key), spaceRoleId: role.id } })
    .catch((err: unknown) => {
      if (typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2002") {
        throw new ActionError("Người dùng vừa được thêm vào space — tải lại trang");
      }
      throw err;
    });
  changed(space.id);
  return {
    userId: user.id,
    name: user.name,
    username: user.username,
    avatarUrl: user.avatarUrl,
    roleKey: role.key,
    roleName: role.name,
    assigned: true,
    isOwner: role.key === OWNER_ROLE_KEY,
  };
}
