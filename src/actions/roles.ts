"use server";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/require-auth";
import { requirePermission } from "@/lib/rbac/require";
import { can, getMyPermissionKeys, isAdminUser } from "@/lib/rbac/can";
import { ActionError } from "@/lib/action-error";
import { ACCOUNT_MSG } from "@/lib/users/account-status-model";
import { assertId, assertIdArray } from "@/lib/ids";
import { isSystemAdmin } from "@/lib/permissions";
import { ENUM_ROLE_TO_KEY, PERMISSIONS } from "@/lib/rbac/catalog";
import {
  ADMIN_ONLY_ROLE_INFO,
  ADMIN_ROLE_LOCKED,
  ADMIN_ROLE_ONLY,
  SELF_ASSIGN_DENIED,
  selfPermissionBlock,
  CEO_ONLY_PERMISSION,
  CEO_ONLY_PERMISSIONS,
  CEO_ROLE_KEYS,
  ceoOnlyAssignBlock,
  ceoOnlyPermissionBlock,
  isCeoRoleKey,
  isRoleColorKey,
  roleDeleteBlock,
  roleInfoChanges,
} from "@/lib/rbac/role-admin-model";
import { isV63RoleKey } from "@/lib/rbac/v63-model";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { withDeniedAudit } from "@/lib/audit/denied-guard";

/** OGS-168 (Anna 19/12): "CEO" = người giữ quyền cấp lương (quyền "chỉ gán" — Admin không tự có). */
const isCeoActor = (userId: string) => can(userId, CEO_ONLY_PERMISSION);
/** Key quyền toàn app hiện hành. Dòng permission cũ còn trong DB (vd sales.* — đã chuyển vào vai trò của space) bị bỏ qua. */
const CATALOG_KEYS: ReadonlySet<string> = new Set(PERMISSIONS.map((p) => p.key));

/** Số role tối đa gán cho 1 user trong 1 lần đặt lại. */
const MAX_ROLES_PER_USER = 50;
/** Đủ để kiểm luật gán role: role Admin, role CEO / mang quyền xem lương / cấp lương (OGS-168). */
const ROLE_GUARD_SELECT = {
  isAdmin: true,
  key: true,
  rolePermissions: {
    where: { permission: { key: { in: [...CEO_ONLY_PERMISSIONS] } } },
    select: { permission: { select: { key: true } } },
  },
} satisfies Prisma.RoleSelect;

/** Chuỗi tự do từ client: phải là string, cắt khoảng trắng, giới hạn độ dài (cột DB). */
function cleanText(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new ActionError(`${label} không hợp lệ`);
  const text = value.trim();
  if (text.length > max) throw new ActionError(`${label} tối đa ${max} ký tự`);
  return text;
}

/** Danh sách role + ma trận quyền + danh mục permission (cho trang /roles). */
export async function getRolesWithMatrix() {
  await requirePermission("roles.view");
  const [roles, permissions] = await Promise.all([
    db.role.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: {
        rolePermissions: { select: { permission: { select: { key: true } } } },
        _count: { select: { userRoles: true } },
      },
    }),
    db.permission.findMany({
      where: { key: { in: [...CATALOG_KEYS] } },
      orderBy: { key: "asc" },
      select: { key: true, module: true, label: true },
    }),
  ]);
  return {
    roles: roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      color: r.color,
      isSystem: r.isSystem,
      isAdmin: r.isAdmin,
      userCount: r._count.userRoles,
      permKeys: r.rolePermissions.map((rp) => rp.permission.key).filter((key) => CATALOG_KEYS.has(key)),
    })),
    permissions,
  };
}

/** User + role (enum + custom) đang gán — cho phần "gán role cho user". */
export async function getUsersWithRoles() {
  await requirePermission("users.view");
  const users = await db.user.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, username: true, avatarUrl: true, role: true, roleAssignments: { select: { roleId: true } } },
  });
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    avatarUrl: u.avatarUrl,
    enumRole: u.role,
    roleIds: u.roleAssignments.map((a) => a.roleId),
  }));
}

export async function createRole(data: { key: string; name: string; description?: string }) {
  const session = await requirePermission("roles.manage");
  return withDeniedAudit(session, { entityType: "role", entityId: null, attempted: AUDIT_ACTIONS.roleCreate }, async () => {
    const key = cleanText(data?.key, "Key", 50).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    if (!key) throw new ActionError("Key không hợp lệ");
    const name = cleanText(data.name, "Tên", 100);
    if (!name) throw new ActionError("Tên không được trống");
    const description = data.description === undefined ? null : cleanText(data.description, "Mô tả", 500) || null;
    const existing = await db.role.findUnique({ where: { key }, select: { id: true } });
    if (existing) throw new ActionError(`Role key "${key}" đã tồn tại`);
    // Role tạo mới luôn isAdmin=false (chỉ system role "admin" có bypass).
    const role = await db.$transaction(async (tx) => {
      const created = await tx.role.create({ data: { key, name, description } });
      await writeAuditLog(tx, { actorId: session.user.id, action: AUDIT_ACTIONS.roleCreate, entityType: "role", entityId: created.id, after: { roleKey: key, name } });
      return created;
    });
    revalidatePath("/roles");
    revalidatePath("/hr/roles");
    return role;
  });
}

/**
 * Chỉ Admin hệ thống (enum ADMIN hoặc giữ role isAdmin — cùng luật bypass của can()) được đổi tên / màu / mô tả và xoá role
 * (OGS-127). CEO / người chỉ có roles.manage bị từ chối. Tạo role + sửa ma trận quyền vẫn theo roles.manage như cũ.
 */
async function requireRoleAdmin() {
  const session = await requireAuth();
  if (!(await isAdminUser(session.user.id))) throw new ActionError(ADMIN_ONLY_ROLE_INFO);
  return session;
}

/**
 * Đổi tên / màu / mô tả role (ngăn chi tiết ở tab Phân quyền). Mỗi trường đổi ghi 1 dòng nhật ký. Role Admin khoá.
 * OGS-421: không phải Admin → ghi lần bị từ chối (access.denied) rồi báo lỗi như cũ.
 */
export async function updateRole(id: string, data: { name?: string; description?: string; color?: string | null }) {
  const session = await withDeniedAudit(await requireAuth(), { entityType: "role", entityId: id, attempted: AUDIT_ACTIONS.roleUpdate }, async () => await requireRoleAdmin());
  const roleId = assertId(id, "Mã role");
  const name = data?.name === undefined ? undefined : cleanText(data.name, "Tên", 100);
  if (name === "") throw new ActionError("Tên không được trống");
  const description = data?.description === undefined ? undefined : cleanText(data.description, "Mô tả", 500) || null;
  const color = data?.color === undefined ? undefined : data.color === null || data.color === "" ? null : data.color;
  if (color !== undefined && color !== null && !isRoleColorKey(color)) throw new ActionError("Màu không hợp lệ");

  await db.$transaction(async (tx) => {
    const role = await tx.role.findUnique({
      where: { id: roleId },
      select: { id: true, key: true, name: true, description: true, color: true, isAdmin: true },
    });
    if (!role) throw new ActionError("Role không tồn tại");
    if (role.isAdmin) throw new ActionError(ADMIN_ROLE_LOCKED);
    const after = {
      name: name ?? role.name,
      description: description === undefined ? role.description : description,
      color: color === undefined ? role.color : color,
    };
    const changes = roleInfoChanges(role, after);
    if (changes.length === 0) return;
    await tx.role.update({ where: { id: role.id }, data: after });
    await tx.roleChangeLog.createMany({
      data: changes.map((c) => ({
        roleId: role.id,
        roleKey: role.key,
        roleName: after.name,
        field: c.field,
        oldValue: c.oldValue,
        newValue: c.newValue,
        changedById: session.user.id,
      })),
    });
    await writeAuditLog(tx, {
      actorId: session.user.id,
      action: AUDIT_ACTIONS.roleUpdate,
      entityType: "role",
      entityId: role.id,
      before: { roleKey: role.key, ...Object.fromEntries(changes.map((c) => [c.field, c.oldValue])) },
      after: { roleKey: role.key, ...Object.fromEntries(changes.map((c) => [c.field, c.newValue])) },
    });
  });
  revalidatePath("/roles");
  revalidatePath("/hr/roles");
}

/**
 * Xoá role: chỉ Admin hệ thống; không xoá role Admin và 4 role gắn loại tài khoản (seed tạo lại); role còn người → chặn, báo số
 * người. Đếm lại + ghi nhật ký + xoá trong 1 transaction. Role hệ thống đã xoá không bị seed tạo lại (system-role-seed.ts).
 * OGS-421: không phải Admin → ghi lần bị từ chối (access.denied) rồi báo lỗi như cũ.
 */
export async function deleteRole(id: string) {
  const session = await withDeniedAudit(await requireAuth(), { entityType: "role", entityId: id, attempted: AUDIT_ACTIONS.roleDelete }, async () => await requireRoleAdmin());
  const roleId = assertId(id, "Mã role");
  await db.$transaction(async (tx) => {
    const role = await tx.role.findUnique({
      where: { id: roleId },
      select: { id: true, key: true, name: true, isSystem: true, isAdmin: true, _count: { select: { userRoles: true } } },
    });
    if (!role) return;
    const blocked = roleDeleteBlock({ ...role, userCount: role._count.userRoles });
    if (blocked) throw new ActionError(blocked);
    await tx.roleChangeLog.create({
      data: { roleId: role.id, roleKey: role.key, roleName: role.name, field: "delete", oldValue: role.name, newValue: null, changedById: session.user.id },
    });
    await tx.role.delete({ where: { id: role.id } });
    await writeAuditLog(tx, {
      actorId: session.user.id,
      action: AUDIT_ACTIONS.roleDelete,
      entityType: "role",
      entityId: role.id,
      before: { roleKey: role.key, name: role.name },
    });
  });
  revalidatePath("/roles");
  revalidatePath("/hr/roles");
}

/**
 * Bật/tắt 1 quyền cho 1 role. Admin role (isAdmin) full access → không cho chỉnh. OGS-168 (Anna 19/12): ô xem lương (hr.salary)
 * và cấp lương (users.salary_grant) chỉ CEO bật / tắt được — Admin / người có roles.manage bị từ chối (CEO_ONLY_GRANT), kể cả với
 * vai trò của chính người sửa. OGS-421: người có roles.manage mà không phải Admin / CEO không tự bật quyền cho vai trò mình đang giữ
 * (chống tự nâng quyền; gỡ bớt vẫn được); mỗi ô đổi thật ghi 1 dòng nhật ký (role_permission.grant / role_permission.revoke).
 */
export async function setRolePermission(roleId: string, permKey: string, granted: boolean) {
  const session = await requirePermission("roles.manage");
  return withDeniedAudit(session, { entityType: "role", entityId: roleId, attempted: granted ? AUDIT_ACTIONS.rolePermissionGrant : AUDIT_ACTIONS.rolePermissionRevoke, detail: { permission: permKey } }, async () => {
    const role = await db.role.findUnique({ where: { id: assertId(roleId, "Mã role") }, select: { id: true, key: true, isAdmin: true } });
    if (!role) throw new ActionError("Role không tồn tại");
    if (role.isAdmin) throw new ActionError("Admin role luôn full access — không chỉnh được");
    if (typeof granted !== "boolean") throw new ActionError("Giá trị cấp quyền không hợp lệ");
    const key = cleanText(permKey, "Permission", 100);
    // Chỉ quyền toàn app trong catalog (quyền trong space — kể cả Bán hàng — cấp ở vai trò của từng space).
    if (!CATALOG_KEYS.has(key)) throw new ActionError("Permission không tồn tại");
    const ceoBlocked = CEO_ONLY_PERMISSIONS.includes(key) ? ceoOnlyPermissionBlock(await isCeoActor(session.user.id), key) : null;
    if (ceoBlocked) throw new ActionError(ceoBlocked);
    if (granted) {
      const [actorIsAdmin, actorIsCeo, holds] = await Promise.all([
        isAdminUser(session.user.id),
        isCeoActor(session.user.id),
        db.userRoleAssignment.count({ where: { userId: session.user.id, roleId: role.id } }),
      ]);
      const selfBlocked = selfPermissionBlock({ granted, actorHoldsRole: holds > 0, actorIsAdmin, actorIsCeo });
      if (selfBlocked) throw new ActionError(selfBlocked);
    }
    const perm = await db.permission.findUnique({ where: { key }, select: { id: true } });
    if (!perm) throw new ActionError("Permission không tồn tại");
    await db.$transaction(async (tx) => {
      const had = (await tx.rolePermission.count({ where: { roleId: role.id, permissionId: perm.id } })) > 0;
      if (had === granted) return;
      if (granted) {
        await tx.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
          create: { roleId: role.id, permissionId: perm.id },
          update: {},
        });
      } else {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: perm.id } });
      }
      await writeAuditLog(tx, {
        actorId: session.user.id,
        action: granted ? AUDIT_ACTIONS.rolePermissionGrant : AUDIT_ACTIONS.rolePermissionRevoke,
        entityType: "role",
        entityId: role.id,
        before: { roleKey: role.key, permission: key, granted: had },
        after: { roleKey: role.key, permission: key, granted },
      });
    });
    revalidatePath("/roles");
  });
}

/**
 * Đặt lại danh sách role cho 1 user (reconcile add/remove). Cần `roles.manage` (gán role = trao quyền, users.edit KHÔNG đủ).
 * Chống leo thang: không phải global ADMIN (enum, đọc từ DB) thì không tự đổi role của chính mình; chỉ ADMIN được thêm / gỡ
 * role isAdmin hoặc đổi role của một tài khoản admin (enum ADMIN hoặc đang giữ role isAdmin). Mọi roleId phải tồn tại.
 * OGS-168: gán / gỡ vai trò CEO hoặc vai trò mang quyền cấp lương — CHỈ CEO (cả Admin, kể cả cho chính mình, bị từ chối).
 */
const V63_ROLE_VIA_COLUMN = "Vai trò CEO, Quản lý kinh doanh, Nhân viên kinh doanh, Tài chính, Nhân sự, Tài chính & Nhân sự gán ở ô Vai trò của người dùng, không gán ở đây";

export async function assignUserRoles(userId: string, roleIds: string[]) {
  const session = await requirePermission("roles.manage");
  return withDeniedAudit(session, { entityType: "user", entityId: userId, attempted: AUDIT_ACTIONS.userRolesSet }, async () => {
    const targetId = assertId(userId, "Mã user");
    const wanted = assertIdArray(roleIds, MAX_ROLES_PER_USER, "Danh sách role");
    const actorIsAdmin = isSystemAdmin(session);
    if (targetId === session.user.id && !actorIsAdmin) throw new ActionError(SELF_ASSIGN_DENIED);
    const target = await db.user.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        role: true,
        accountStatus: true,
        roleAssignments: { select: { roleId: true, role: { select: ROLE_GUARD_SELECT } } },
      },
    });
    if (!target) throw new ActionError("User không tồn tại");

    const targetIsAdmin = target.role === "ADMIN" || target.roleAssignments.some((a) => a.role.isAdmin);
    if (targetIsAdmin && !actorIsAdmin) throw new ActionError(ADMIN_ROLE_ONLY);

    const have = new Set(target.roleAssignments.map((a) => a.roleId));
    const want = new Set(wanted);
    const toAdd = wanted.filter((r) => !have.has(r));
    const toRemove = target.roleAssignments.filter((a) => !want.has(a.roleId));
    const added = toAdd.length ? await db.role.findMany({ where: { id: { in: toAdd } }, select: { id: true, ...ROLE_GUARD_SELECT } }) : [];
    if (added.length !== toAdd.length) throw new ActionError("Role không tồn tại");
    // OGS-166: 5 vai trò v63_* đi theo cột "Vai trò V6.3" của người dùng (setV63Role — đồng bộ + ghi audit_log), không gán / gỡ tay ở đây.
    if (added.some((r) => isV63RoleKey(r.key)) || toRemove.some((a) => isV63RoleKey(a.role.key))) throw new ActionError(V63_ROLE_VIA_COLUMN);
    const touchesAdminRole = added.some((r) => r.isAdmin) || toRemove.some((a) => a.role.isAdmin);
    if (touchesAdminRole && !actorIsAdmin) throw new ActionError(ADMIN_ROLE_ONLY);
    const changed = [...added, ...toRemove.map((a) => a.role)].map((r) => ({ key: r.key, permKeys: r.rolePermissions.map((rp) => rp.permission.key) }));
    if (changed.length) {
      const ceoBlocked = ceoOnlyAssignBlock(await isCeoActor(session.user.id), changed);
      if (ceoBlocked) throw new ActionError(ceoBlocked);
    }
    // OGS-168: không hạ vai trò CEO của CEO đang hoạt động cuối cùng.
    if (target.accountStatus !== "LOCKED" && toRemove.some((a) => isCeoRoleKey(a.role.key))) {
      const keepsCeo = target.roleAssignments.some((a) => isCeoRoleKey(a.role.key) && want.has(a.roleId));
      const otherCeos = keepsCeo
        ? 1
        : await db.user.count({
            where: { id: { not: target.id }, accountStatus: { not: "LOCKED" }, roleAssignments: { some: { role: { key: { in: [...CEO_ROLE_KEYS] } } } } },
          });
      if (otherCeos === 0) throw new ActionError(ACCOUNT_MSG.lastCeoRole);
    }

    if (added.length || toRemove.length) {
      const beforeKeys = target.roleAssignments.map((a) => a.role.key);
      const removedKeys = new Set(toRemove.map((a) => a.role.key));
      const afterKeys = [...beforeKeys.filter((k) => !removedKeys.has(k)), ...added.map((r) => r.key)];
      await db.$transaction(async (tx) => {
        if (added.length) {
          await tx.userRoleAssignment.createMany({
            data: added.map((r) => ({ userId: target.id, roleId: r.id, assignedById: session.user.id })),
            skipDuplicates: true,
          });
        }
        if (toRemove.length) {
          await tx.userRoleAssignment.deleteMany({ where: { userId: target.id, roleId: { in: toRemove.map((a) => a.roleId) } } });
        }
        await writeAuditLog(tx, {
          actorId: session.user.id,
          action: AUDIT_ACTIONS.userRolesSet,
          entityType: "user",
          entityId: target.id,
          before: { roles: beforeKeys },
          after: { roles: afterKeys },
        });
      });
    }
    await syncEnumRoleFromAssignments(target.id, target.role);
    revalidatePath("/roles");
    revalidatePath("/users");
  });
}

/**
 * Giữ enum User.role khớp role HỆ THỐNG đang gán ở /roles (Admin / QA / Developer / Sale / Operation) — chiều ngược
 * của syncEnumRoleAssignment (users.ts). Enum còn được dùng ở vài chỗ cũ (luật DEV của bug, mặc định khi tạo user…).
 * Enum hiện tại vẫn còn trong các role hệ thống đang gán → giữ; không thì lấy role hệ thống đầu tiên (theo thứ tự);
 * không còn role hệ thống nào → giữ nguyên. Đổi sang / khỏi ADMIN đã bị chặn ở trên nếu người gọi không phải ADMIN.
 */
async function syncEnumRoleFromAssignments(userId: string, currentEnum: string): Promise<void> {
  // Bot (enum SYSTEM) giữ nguyên SYSTEM dù được gán role ở /roles: 11/12 gán qa + dev cho 5 bot → enum SYSTEM bị ghi thành QA → OGS-146
  // chặn space Dự án (chỉ SYSTEM được miễn) → bot không thấy việc, Agent Dev đứng 3 ngày (15/12). Role gán vẫn cộng quyền như thường.
  if (currentEnum === "SYSTEM") return;
  const systemRoles = await db.userRoleAssignment.findMany({
    where: { userId, role: { isSystem: true } },
    select: { role: { select: { key: true, sortOrder: true } } },
    orderBy: { role: { sortOrder: "asc" } },
  });
  const enumByKey = new Map(Object.entries(ENUM_ROLE_TO_KEY).map(([enumRole, key]) => [key, enumRole as keyof typeof ENUM_ROLE_TO_KEY]));
  const assigned = systemRoles.map((a) => enumByKey.get(a.role.key)).filter((r): r is keyof typeof ENUM_ROLE_TO_KEY => !!r);
  if (assigned.length === 0 || assigned.includes(currentEnum as keyof typeof ENUM_ROLE_TO_KEY)) return;
  await db.user.update({ where: { id: userId }, data: { role: assigned[0] } });
}

/** Quyền hiệu lực của user hiện tại (để gate UI). */
export async function getMyPermissions() {
  const session = await requireAuth();
  return getMyPermissionKeys(session.user.id);
}
