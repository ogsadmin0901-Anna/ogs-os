"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { requirePermission } from "@/lib/rbac/require";
import { can } from "@/lib/rbac/can";
import { ENUM_ROLE_TO_KEY } from "@/lib/rbac/catalog";
import { hash } from "bcryptjs";
import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { isSystemAdmin } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { deleteAvatarObject, ownedAvatarKey } from "@/lib/avatar-storage";
import { revokeAllUserGrants } from "@/lib/mcp/oauth";
import { isSystemUsername } from "@/lib/system-users";
import { contactEmailOf } from "@/lib/users/user-activity-model";
import { agentLastSeen } from "@/lib/users/agent-last-seen";
import {
  ACCOUNT_MSG,
  deleteHistoryBlocker,
  lockBlocker,
  loginChangeBlocker,
  SALARY_SENSITIVE_KEYS,
  statusWrite,
  type AccountStatusValue,
} from "@/lib/users/account-status-model";
import { CEO_ROLE_KEYS, isCeoRoleKey } from "@/lib/rbac/role-admin-model";
import { v63RolesOfUser } from "@/lib/rbac/v63-model";
import { PASSWORD_MSG, tempPasswordError } from "@/lib/users/password-reset-model";
import { assignQueueItem, enqueueOpenTasks, loadReassignQueue, type ReassignQueueData } from "@/lib/users/reassign-server";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { withDeniedAudit } from "@/lib/audit/denied-guard";

const ROLE_VALUES = ["ADMIN", "QA", "DEV", "SALE", "OPERATION"] as const;
/** Role mặc định khi tạo user (form "Add User" chọn sẵn) — người không có roles.manage chỉ tạo được với role này. */
const DEFAULT_NEW_USER_ROLE = "DEV";

const createUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  username: z.string().trim().min(1, "Username is required").max(50),
  password: z.string().min(6, "Password must be at least 6 characters").max(200),
  role: z.enum(ROLE_VALUES),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  username: z.string().trim().min(1).max(50).optional(),
  password: z.string().min(6).max(200).optional(),
  role: z.enum(ROLE_VALUES).optional(),
});

// Chống leo thang quyền: users.create / users.edit / users.delete là quyền giao được cho role thường, nhưng CHỈ global ADMIN
// (enum User.role === "ADMIN", đọc lại từ DB mỗi request) mới được cấp role ADMIN hoặc đụng tới một tài khoản admin.
// Tài khoản admin = enum ADMIN hoặc đang giữ role RBAC isAdmin. Không bao giờ khoá / xoá / hạ quyền admin đang hoạt động cuối cùng.
const ADMIN_ONLY_ROLE = ACCOUNT_MSG.adminOnlyRole;
const ADMIN_ONLY_TARGET = ACCOUNT_MSG.adminOnlyTarget;
const LAST_ADMIN = ACCOUNT_MSG.lastAdmin;
const USER_NOT_FOUND = "User not found";
// Đổi role (enum) = trao quyền → cần roles.manage (như gán role ở /roles) HOẶC users.role (OGS-168: People / CEO đổi vai trò mà không
// sửa được ma trận quyền). users.edit chỉ sửa thông tin / khoá / mật khẩu.
const ROLE_CHANGE_DENIED = ACCOUNT_MSG.roleChangeDenied;
const SELF_ROLE_DENIED = ACCOUNT_MSG.selfRoleDenied;
const CREATE_ROLE_DENIED = ACCOUNT_MSG.createRoleDenied;

const TARGET_SELECT = {
  id: true,
  role: true,
  username: true,
  accountStatus: true,
  // Role admin (isAdmin) → tài khoản Admin; role CEO → luật "CEO cuối cùng".
  roleAssignments: {
    where: { role: { OR: [{ isAdmin: true }, { key: { in: [...CEO_ROLE_KEYS] } }] } },
    select: { role: { select: { isAdmin: true, key: true } } },
  },
} satisfies Prisma.UserSelect;
type Target = Prisma.UserGetPayload<{ select: typeof TARGET_SELECT }>;

const isAdminAccount = (user: Target) => user.role === "ADMIN" || user.roleAssignments.some((a) => a.role.isAdmin);
const isCeoAccount = (user: Target) => user.roleAssignments.some((a) => isCeoRoleKey(a.role.key));
const NOT_LOCKED = { accountStatus: { not: "LOCKED" } } satisfies Prisma.UserWhereInput;

/** Nạp user đích; người gọi không phải ADMIN mà đích là tài khoản admin → ActionError. */
async function loadTarget(session: AuthSession, id: unknown, client: Prisma.TransactionClient = db): Promise<Target> {
  const target = await client.user.findUnique({ where: { id: assertId(id, "Mã user") }, select: TARGET_SELECT });
  if (!target) throw new ActionError(USER_NOT_FOUND);
  if (isAdminAccount(target) && !isSystemAdmin(session)) throw new ActionError(ADMIN_ONLY_TARGET);
  return target;
}

/** Đích là admin (enum) chưa khóa và không còn admin chưa khóa nào khác. */
async function isLastActiveAdmin(client: Prisma.TransactionClient, target: Target): Promise<boolean> {
  if (target.role !== "ADMIN" || target.accountStatus === "LOCKED") return false;
  const others = await client.user.count({ where: { role: "ADMIN", ...NOT_LOCKED, id: { not: target.id } } });
  return others === 0;
}

/** Đích giữ vai trò CEO, chưa khóa và không còn ai khác giữ CEO chưa khóa (OGS-168). */
async function isLastActiveCeo(client: Prisma.TransactionClient, target: Target): Promise<boolean> {
  if (!isCeoAccount(target) || target.accountStatus === "LOCKED") return false;
  const others = await client.user.count({
    where: { ...NOT_LOCKED, id: { not: target.id }, roleAssignments: { some: { role: { key: { in: [...CEO_ROLE_KEYS] } } } } },
  });
  return others === 0;
}

/** Đích là admin (enum) đang hoạt động và không còn admin hoạt động nào khác → ActionError. */
async function assertNotLastActiveAdmin(client: Prisma.TransactionClient, target: Target): Promise<void> {
  if (await isLastActiveAdmin(client, target)) throw new ActionError(LAST_ADMIN);
}

/** Người gọi đổi được vai trò (enum): roles.manage (như cũ) hoặc users.role (OGS-168 — People / CEO). */
async function canChangeRoles(userId: string): Promise<boolean> {
  return (await can(userId, "roles.manage")) || (await can(userId, "users.role"));
}

/**
 * Đổi enum role của `target` sang `nextRole`: cần roles.manage hoặc users.role; người không phải ADMIN không tự đổi role của mình.
 * Gửi lại đúng role hiện tại (form sửa luôn gửi role) không tính là đổi.
 */
async function assertCanChangeRole(session: AuthSession, target: Target, nextRole: string | undefined): Promise<void> {
  if (nextRole === undefined || nextRole === target.role) return;
  if (!(await canChangeRoles(session.user.id))) throw new ActionError(ROLE_CHANGE_DENIED);
  if (target.id === session.user.id && !isSystemAdmin(session)) throw new ActionError(SELF_ROLE_DENIED);
}

/**
 * Chống chiếm tài khoản (OGS-168): người không phải Admin / CEO đổi mật khẩu hoặc tên đăng nhập của tài khoản CEO / có quyền lương
 * (theo vai trò hoặc bật riêng) / sửa được ma trận quyền → ActionError (API 403). Sửa tên hiển thị, khóa, đổi vai trò vẫn được.
 */
async function assertCanChangeLogin(
  session: AuthSession,
  client: Prisma.TransactionClient,
  target: Target,
  next: { username?: string; password?: string },
): Promise<void> {
  const changesLogin = !!next.password || (next.username !== undefined && next.username !== target.username);
  if (!changesLogin) return;
  const actorTrusted = isSystemAdmin(session) || (await can(session.user.id, "users.salary_grant"));
  if (actorTrusted) return;
  const detail = await client.user.findUnique({
    where: { id: target.id },
    select: {
      salaryAccess: true,
      roleAssignments: {
        select: {
          role: {
            select: {
              rolePermissions: {
                where: { permission: { key: { in: [...SALARY_SENSITIVE_KEYS] } } },
                select: { permission: { select: { key: true } } },
              },
            },
          },
        },
      },
    },
  });
  const blocker = loginChangeBlocker({
    changesLogin,
    actorTrusted,
    target: {
      isCeo: isCeoAccount(target),
      salaryAccess: detail?.salaryAccess ?? false,
      roleKeys: detail?.roleAssignments.flatMap((a) => a.role.rolePermissions.map((rp) => rp.permission.key)) ?? [],
    },
  });
  if (blocker) throw new ActionError(blocker);
}

/** Kiểm "admin cuối cùng" + ghi trong cùng 1 transaction Serializable (2 admin khoá nhau cùng lúc không lọt). */
function serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/**
 * Mirror enum User.role → UserRoleAssignment (system role tương ứng) để ma trận /roles hiển thị đúng.
 * Gỡ assignment của enum-role CŨ (nếu đổi) + thêm enum-role MỚI; giữ nguyên các custom role khác.
 */
async function syncEnumRoleAssignment(
  userId: string,
  newRole: (typeof ROLE_VALUES)[number],
  prevRole?: string | null,
  client: Prisma.TransactionClient | typeof db = db,
) {
  const sysRoles = await client.role.findMany({ where: { isSystem: true }, select: { id: true, key: true } });
  const byKey = new Map(sysRoles.map((r) => [r.key, r.id]));
  if (prevRole && prevRole !== newRole) {
    const prevKey = ENUM_ROLE_TO_KEY[prevRole as keyof typeof ENUM_ROLE_TO_KEY];
    const prevId = prevKey ? byKey.get(prevKey) : undefined;
    if (prevId) await client.userRoleAssignment.deleteMany({ where: { userId, roleId: prevId } });
  }
  const newId = byKey.get(ENUM_ROLE_TO_KEY[newRole]);
  if (newId) {
    await client.userRoleAssignment.upsert({
      where: { userId_roleId: { userId, roleId: newId } },
      create: { userId, roleId: newId },
      update: {},
    });
  }
}

// Prisma unique-constraint violation — for User this is a duplicate username.
function isDuplicateUsername(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  username: true,
  role: true,
  locked: true,
  // OGS-168: Chờ kích hoạt / Đang hoạt động / Đã khóa ("locked" = bản sao LOCKED, giữ cho chỗ cũ).
  accountStatus: true,
  createdAt: true,
  // Hồ sơ (/profile) — người tự cập nhật; bảng quản lý user hiện chức danh + liên hệ.
  avatarUrl: true,
  jobTitle: true,
  phone: true,
  contactEmail: true,
} satisfies Prisma.UserSelect;

/** OGS-421: mọi thao tác ghi tài khoản ghi nhật ký (audit_log); bị từ chối vì thiếu quyền → dòng access.denied. */
export async function createUser(data: z.input<typeof createUserSchema>) {
  const session = await requirePermission("users.create");
  const role = typeof data === "object" && data !== null ? (data as { role?: unknown }).role : undefined;
  return withDeniedAudit(session, { entityType: "user", entityId: null, attempted: AUDIT_ACTIONS.userCreate, detail: { role } }, async () => {
    const validated = parseInput(createUserSchema, data);
    if (validated.role === "ADMIN" && !isSystemAdmin(session)) throw new ActionError(ADMIN_ONLY_ROLE);
    if (validated.role !== DEFAULT_NEW_USER_ROLE && !(await canChangeRoles(session.user.id))) {
      throw new ActionError(CREATE_ROLE_DENIED);
    }
    const hashedPassword = await hash(validated.password, 12);

    // Tạo user + đồng bộ vai + ghi nhật ký trong CÙNG transaction — lỗi giữa chừng thì không có user thiếu nhật ký.
    let user;
    try {
      user = await db.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            name: validated.name,
            username: validated.username,
            password: hashedPassword,
            role: validated.role,
            // OGS-168: tài khoản mới ở Chờ kích hoạt — đăng nhập lần đầu thành công thì sang Đang hoạt động (auth-credentials.ts).
            accountStatus: "PENDING",
          },
          select: PUBLIC_USER_SELECT,
        });
        await syncEnumRoleAssignment(created.id, validated.role, null, tx); // để /roles hiển thị role ngay
        await writeAuditLog(tx, {
          actorId: session.user.id,
          action: AUDIT_ACTIONS.userCreate,
          entityType: "user",
          entityId: created.id,
          after: { username: created.username, role: created.role, accountStatus: created.accountStatus },
        });
        return created;
      });
    } catch (e) {
      if (isDuplicateUsername(e)) throw new ActionError("Tên đăng nhập đã tồn tại");
      throw e;
    }

    revalidatePath("/users");
    revalidatePath("/roles");
    return user;
  });
}

export async function updateUser(id: string, data: z.input<typeof updateUserSchema>) {
  const session = await requirePermission("users.edit");
  const role = typeof data === "object" && data !== null ? (data as { role?: unknown }).role : undefined;
  return withDeniedAudit(session, { entityType: "user", entityId: id, attempted: role === undefined ? "user.update" : AUDIT_ACTIONS.userRoleSet, detail: role === undefined ? undefined : { role } }, async () => {
    const validated = parseInput(updateUserSchema, data);
    if (validated.role === "ADMIN" && !isSystemAdmin(session)) throw new ActionError(ADMIN_ONLY_ROLE);

    const updateData: Prisma.UserUpdateInput = {
      ...(validated.name !== undefined ? { name: validated.name } : {}),
      ...(validated.username !== undefined ? { username: validated.username } : {}),
      ...(validated.role !== undefined ? { role: validated.role } : {}),
      ...(validated.password ? { password: await hash(validated.password, 12) } : {}),
    };

    let result: { user: Prisma.UserGetPayload<{ select: typeof PUBLIC_USER_SELECT }>; prevRole: string };
    try {
      result = await serializable(async (tx) => {
        const target = await loadTarget(session, id, tx);
        await assertCanChangeRole(session, target, validated.role);
        await assertCanChangeLogin(session, tx, target, validated);
        if (validated.role !== undefined && validated.role !== "ADMIN") await assertNotLastActiveAdmin(tx, target);
        const user = await tx.user.update({ where: { id: target.id }, data: updateData, select: PUBLIC_USER_SELECT });
        if (user.role !== target.role) {
          await writeAuditLog(tx, {
            actorId: session.user.id,
            action: AUDIT_ACTIONS.userRoleSet,
            entityType: "user",
            entityId: target.id,
            before: { role: target.role },
            after: { role: user.role },
          });
        }
        const usernameChanged = user.username !== target.username;
        if (usernameChanged || validated.password) {
          // Chỉ ghi "có đổi" — không ghi mật khẩu (cũ / mới / mã băm).
          await writeAuditLog(tx, {
            actorId: session.user.id,
            action: AUDIT_ACTIONS.userLoginSet,
            entityType: "user",
            entityId: target.id,
            before: usernameChanged ? { username: target.username } : null,
            after: { ...(usernameChanged ? { username: user.username } : {}), credentialChanged: !!validated.password },
          });
        }
        return { user, prevRole: target.role };
      });
    } catch (e) {
      if (isDuplicateUsername(e)) throw new ActionError("Tên đăng nhập đã tồn tại");
      throw e;
    }

    if (validated.role) {
      await syncEnumRoleAssignment(result.user.id, validated.role, result.prevRole); // đồng bộ ma trận /roles
      revalidatePath("/roles");
    }
    // Admin đặt lại mật khẩu = cắt mọi ứng dụng người đó đã kết nối (connector Claude — docs/MCP.md).
    if (validated.password) await revokeAllUserGrants(result.user.id).catch((err: unknown) => console.error("[users] không ngắt được kết nối ứng dụng", err));
    revalidatePath("/users");
    return result.user;
  });
}

/**
 * Đặt lại mật khẩu (OGS-236 — nút "Đặt lại mật khẩu" ở /users và bước 5 Sửa hồ sơ Nhân sự): Admin / CEO (users.edit, kiểm ở đây — không
 * chỉ ẩn nút) gõ mật khẩu tạm → lưu mã băm, bật cờ "phải đổi mật khẩu", ghi lúc đặt lại (phiên web / token app đăng nhập trước đó bị cắt —
 * src/lib/require-auth.ts), cắt connector Claude + thiết bị nhận thông báo đẩy. Cùng luật chống leo thang như đổi mật khẩu ở form Sửa
 * (tài khoản Admin chỉ Admin đặt lại; tài khoản CEO / có quyền lương chỉ Admin / CEO). Tự đặt lại cho mình: được, cũng bật cờ.
 * Không trả / ghi mật khẩu ở đâu.
 */
export async function resetUserPassword(id: string, password: string): Promise<{ mustChangePassword: true }> {
  const session = await requirePermission("users.edit");
  return withDeniedAudit(session, { entityType: "user", entityId: id, attempted: AUDIT_ACTIONS.userPasswordReset }, async () => {
    const problem = tempPasswordError(password);
    if (problem) throw new ActionError(problem);
    const passwordHash = await hash(password, 12);

    const userId = await serializable(async (tx) => {
      const target = await loadTarget(session, id, tx);
      // Bot (role SYSTEM) không đăng nhập bằng mật khẩu — chặn ở máy chủ, không chỉ ẩn nút.
      if (target.role === "SYSTEM") throw new ActionError(PASSWORD_MSG.systemAccount);
      await assertCanChangeLogin(session, tx, target, { password });
      await tx.user.update({
        where: { id: target.id },
        data: { password: passwordHash, mustChangePassword: true, passwordResetAt: new Date() },
      });
      await writeAuditLog(tx, {
        actorId: session.user.id,
        action: AUDIT_ACTIONS.userPasswordReset,
        entityType: "user",
        entityId: target.id,
        after: { mustChangeOnLogin: true },
      });
      return target.id;
    });
    await cutConnections(userId);
    revalidatePath("/users");
    return { mustChangePassword: true };
  });
}

/** Cắt mọi kết nối còn lại của người bị khóa: connector Claude (MCP) + điện thoại nhận thông báo đẩy. Web / app / SSE tự bị chặn vì
 * mỗi request đọc lại trạng thái từ DB (src/lib/require-auth.ts). Lỗi chỉ ghi log — tài khoản đã khóa rồi. */
async function cutConnections(userId: string): Promise<void> {
  await Promise.all([
    revokeAllUserGrants(userId).catch((err: unknown) => console.error("[users] không ngắt được kết nối ứng dụng", err)),
    db.mobileDevice.deleteMany({ where: { userId } }).catch((err: unknown) => console.error("[users] không gỡ được thiết bị", err)),
  ]);
}

/**
 * Khóa tài khoản (OGS-168): → Đã khóa, chặn đăng nhập, cắt phiên; việc + việc con đang mở của người đó vào hàng chờ phân công lại
 * (việc vẫn giữ người làm cũ). Không tự khóa mình, không khóa Admin / CEO đang hoạt động cuối cùng. Khóa lại không tạo mục trùng.
 */
export async function lockUser(id: string): Promise<{ accountStatus: AccountStatusValue; queued: number }> {
  const session = await requirePermission("users.edit");
  return withDeniedAudit(session, { entityType: "user", entityId: id, attempted: AUDIT_ACTIONS.userLock }, async () => {
    const userId = assertId(id, "Mã user");
    if (session.user.id === userId) throw new ActionError(ACCOUNT_MSG.lockSelf);

    const queued = await serializable(async (tx) => {
      const target = await loadTarget(session, userId, tx);
      const blocker = lockBlocker({
        actorId: session.user.id,
        targetId: target.id,
        lastActiveAdmin: await isLastActiveAdmin(tx, target),
        lastActiveCeo: await isLastActiveCeo(tx, target),
      });
      if (blocker) throw new ActionError(blocker);
      if (target.accountStatus !== "LOCKED") await tx.user.update({ where: { id: target.id }, data: statusWrite("LOCKED") });
      const count = await enqueueOpenTasks(tx, target.id);
      // Khoá người không còn việc nào vẫn ghi; khoá lại người đã khoá mà không thêm mục hàng chờ thì không ghi (không có gì đổi).
      if (target.accountStatus !== "LOCKED" || count > 0) {
        await writeAuditLog(tx, {
          actorId: session.user.id,
          action: AUDIT_ACTIONS.userLock,
          entityType: "user",
          entityId: target.id,
          before: { accountStatus: target.accountStatus },
          after: { accountStatus: "LOCKED", queuedTasks: count },
        });
      }
      return count;
    });
    await cutConnections(userId);
    revalidatePath("/users");
    revalidatePath("/hr/reassign");
    return { accountStatus: "LOCKED", queued };
  });
}

/** Mở khóa (OGS-168): Đã khóa → Đang hoạt động. Mục hàng chờ đang Chờ giữ nguyên để quản lý xử lý. */
export async function unlockUser(id: string): Promise<{ accountStatus: AccountStatusValue }> {
  const session = await requirePermission("users.edit");
  return withDeniedAudit(session, { entityType: "user", entityId: id, attempted: AUDIT_ACTIONS.userUnlock }, async () => {
    const userId = assertId(id, "Mã user");
    await serializable(async (tx) => {
      const target = await loadTarget(session, userId, tx);
      if (target.accountStatus !== "LOCKED") return;
      await tx.user.update({ where: { id: target.id }, data: statusWrite("ACTIVE") });
      await writeAuditLog(tx, {
        actorId: session.user.id,
        action: AUDIT_ACTIONS.userUnlock,
        entityType: "user",
        entityId: target.id,
        before: { accountStatus: "LOCKED" },
        after: { accountStatus: "ACTIVE" },
      });
    });
    revalidatePath("/users");
    return { accountStatus: "ACTIVE" };
  });
}

/** Đổi vai trò (enum, OGS-168 — PATCH /api/users/:id/role): như ô Vai trò ở form sửa (roles.manage hoặc users.role). */
export async function changeUserRole(id: string, role: string) {
  return updateUser(id, { role: role as (typeof ROLE_VALUES)[number] });
}

/**
 * Bật / tắt quyền xem lương riêng cho 1 người (OGS-168). CHỈ CEO (quyền "chỉ gán" users.salary_grant — Admin không tự có, People
 * không có). Được xem lương = vai trò có hr.salary HOẶC cờ này; tắt cờ không lấy mất quyền theo vai trò. Bot không được cấp.
 */
export async function setSalaryAccess(id: string, enabled: boolean): Promise<{ salaryAccess: boolean }> {
  const session = await requireAuth();
  return withDeniedAudit(session, { entityType: "user", entityId: id, attempted: AUDIT_ACTIONS.userSalaryAccessSet, detail: { salaryAccess: enabled } }, async () => {
    if (!(await can(session.user.id, "users.salary_grant"))) throw new ActionError(ACCOUNT_MSG.salaryDenied);
    const value = parseInput(z.boolean(), enabled);
    const target = await db.user.findUnique({ where: { id: assertId(id, "Mã user") }, select: { id: true, role: true, salaryAccess: true } });
    if (!target) throw new ActionError(USER_NOT_FOUND);
    if (target.role === "SYSTEM" && value) throw new ActionError(ACCOUNT_MSG.salarySystem);
    if (target.salaryAccess !== value) {
      await db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { salaryAccess: value } });
        await writeAuditLog(tx, {
          actorId: session.user.id,
          action: AUDIT_ACTIONS.userSalaryAccessSet,
          entityType: "user",
          entityId: target.id,
          before: { salaryAccess: target.salaryAccess },
          after: { salaryAccess: value },
        });
      });
    }
    revalidatePath("/users");
    return { salaryAccess: value };
  });
}

/** Quyền xử lý hàng chờ phân công lại: CEO, People (v63_ppl), Admin (bypass) — quyền users.reassign. */
async function requireReassign(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await can(session.user.id, "users.reassign"))) throw new ActionError(ACCOUNT_MSG.reassignDenied);
  return session;
}

/** Hàng chờ phân công lại (GET /api/reassign-queue + màn Nhân sự & Phân quyền → Hàng chờ phân công lại): mục đang Chờ + người nhận. */
export async function getReassignQueue(): Promise<ReassignQueueData> {
  await requireReassign();
  return loadReassignQueue();
}

/** Chọn người nhận cho 1 mục hàng chờ: việc đổi người làm, mục → Đã phân công. Không tự gán — luôn do quản lý chọn. */
export async function assignReassignItem(itemId: string, receiverId: string): Promise<void> {
  const session = await requireReassign();
  await assignQueueItem(session.user.id, itemId, receiverId);
  revalidatePath("/hr/reassign");
}

/**
 * Xoá tài khoản. OGS-421: còn lịch sử chấm công hoặc OT → chặn (khoá ngoại ở DB xoá theo — giữ nguyên, chặn ở đây), gợi ý Khoá tài
 * khoản. Xoá được → ghi nhật ký (tên đăng nhập + loại tài khoản để còn nhận ra người đã xoá).
 */
export async function deleteUser(id: string) {
  const session = await requirePermission("users.delete");
  return withDeniedAudit(session, { entityType: "user", entityId: id, attempted: AUDIT_ACTIONS.userDelete }, async () => {
    const userId = assertId(id, "Mã user");
    if (session.user.id === userId) throw new ActionError("Cannot delete yourself");

    const deleted = await serializable(async (tx) => {
      const target = await loadTarget(session, userId, tx);
      await assertNotLastActiveAdmin(tx, target);
      if (await isLastActiveCeo(tx, target)) throw new ActionError(ACCOUNT_MSG.lastCeo);
      const [attendanceLogs, otRequests] = await Promise.all([
        tx.attendanceLog.count({ where: { userId: target.id } }),
        tx.otRequest.count({ where: { userId: target.id } }),
      ]);
      const historyBlocked = deleteHistoryBlocker({ attendanceLogs, otRequests });
      if (historyBlocked) throw new ActionError(historyBlocked);
      const removed = await tx.user.delete({ where: { id: target.id }, select: { id: true, avatarUrl: true } });
      await writeAuditLog(tx, {
        actorId: session.user.id,
        action: AUDIT_ACTIONS.userDelete,
        entityType: "user",
        entityId: target.id,
        before: { username: target.username, role: target.role, accountStatus: target.accountStatus },
      });
      return removed;
    });
    // Ảnh đại diện trên R2 không còn ai dùng (chỉ xoá object đúng tiền tố avatars/<userId>-).
    await deleteAvatarObject(ownedAvatarKey(deleted.id, deleted.avatarUrl));
    revalidatePath("/users");
  });
}

const LIST_USER_SELECT = {
  ...PUBLIC_USER_SELECT,
  lastSeen: true,
  salaryAccess: true,
  // Vai trò V6.3 (OGS-219: ô "Vai trò V6.3" của hộp sửa người dùng — chỉ trả cho người có users.view).
  v63Role: true,
  // OGS-329: mọi vai V6.3 đang giữ (ô Vai trò chọn nhiều).
  v63Roles: true,
  // Email công việc (hồ sơ nhân viên) — thay cho email liên hệ khi người dùng chưa điền ở /profile (OGS-147).
  employee: { select: { workEmail: true } },
} satisfies Prisma.UserSelect;

/**
 * 1 dòng của danh sách người dùng. lastActiveAt / isAgent / isSystemAccount chỉ có khi người gọi có users.view (OGS-147: trước chỉ Admin;
 * OGS-421: cột "Hoạt động gần nhất" hiện cho mọi người mở được màn Người dùng).
 */
export type UserListRow = Prisma.UserGetPayload<{ select: typeof PUBLIC_USER_SELECT }> & {
  /** Lần hoạt động cuối, ISO (người: heartbeat; agent: token / hồ sơ vai như Agent Hub); null = chưa bao giờ. */
  lastActiveAt?: string | null;
  /** Tài khoản agent (AGENT_WHERE) — hiện "Đang chạy / Tắt" thay cho Online. */
  isAgent?: boolean;
  /** OGS-421: Bot / tài khoản hệ thống (agent, role SYSTEM, username hệ thống) — hiện ở mục "Tài khoản hệ thống", không ở Người dùng. */
  isSystemAccount?: boolean;
  /** Quyền xem lương bật riêng (OGS-168) — CHỈ trả cho người cấp được (CEO, users.salary_grant). */
  salaryAccess?: boolean;
  /** Vai trò V6.3 (cột v63_role; null = Chưa gán) — chỉ có khi người gọi có users.view (OGS-219). OGS-329: = vai chính. */
  v63Role?: string | null;
  /** OGS-329: mọi vai V6.3 đang giữ (vai chính đứng đầu; [] = Chưa gán) — chỉ có khi người gọi có users.view. */
  v63Roles?: string[];
};

export async function getAllUsers(): Promise<UserListRow[]> {
  const session = await requireAuth();
  const rows = await db.user.findMany({
    select: LIST_USER_SELECT,
    orderBy: { name: "asc" },
  });
  // users.view (admin bypass) → full roster + liên hệ. Khác (goal owner pickers) chỉ cần id/name/role (+ avatar, chức danh) —
  // không lộ username đăng nhập / trạng thái khoá / số điện thoại / email liên hệ / lần hoạt động cuối của cả danh sách.
  if (!(await can(session.user.id, "users.view"))) {
    return rows.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      createdAt: u.createdAt,
      avatarUrl: u.avatarUrl,
      jobTitle: u.jobTitle,
      username: "",
      locked: false,
      accountStatus: "ACTIVE",
      phone: null,
      contactEmail: null,
    }));
  }
  // Lần hoạt động cuối (OGS-421: mọi người có users.view — cột "Hoạt động gần nhất"). Agent: lần dùng token / báo hồ sơ vai (không lấy token).
  const agents = await agentLastSeen(new Date());
  const showSalary = await can(session.user.id, "users.salary_grant");
  return rows.map(({ lastSeen, employee, salaryAccess, v63Roles, ...u }) => {
    const row: UserListRow = {
      ...u,
      v63Roles: v63RolesOfUser({ v63Role: u.v63Role, v63Roles }),
      contactEmail: contactEmailOf(u.contactEmail, employee?.workEmail),
      ...(showSalary ? { salaryAccess } : {}),
    };
    const isAgent = agents.has(u.id);
    const at = isAgent ? agents.get(u.id) : lastSeen;
    const isSystemAccount = isAgent || u.role === "SYSTEM" || isSystemUsername(u.username);
    return { ...row, isAgent, isSystemAccount, lastActiveAt: at?.toISOString() ?? null };
  });
}

/** Danh sách tài khoản cho API (GET /api/users — OGS-168): cần users.view (không có → 403), khác getAllUsers (trả bản rút gọn). */
export async function listUsersForAdmin(): Promise<UserListRow[]> {
  await requirePermission("users.view");
  return getAllUsers();
}
