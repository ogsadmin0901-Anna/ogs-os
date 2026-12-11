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
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { contactEmailOf, latestDate } from "@/lib/users/user-activity-model";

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
const ADMIN_ONLY_ROLE = "Chỉ Admin mới được cấp quyền Admin";
const ADMIN_ONLY_TARGET = "Chỉ Admin mới được sửa, khoá hoặc xoá tài khoản Admin";
const LAST_ADMIN = "Không thể khoá, xoá hoặc hạ quyền Admin đang hoạt động cuối cùng";
const USER_NOT_FOUND = "User not found";
// Đổi role (enum) = trao quyền → cần roles.manage như gán role ở /roles (users.edit chỉ sửa thông tin / khoá / mật khẩu).
const ROLE_CHANGE_DENIED = "Cần quyền quản lý role (roles.manage) để đổi role của user";
const SELF_ROLE_DENIED = "Không tự đổi role của chính mình — nhờ Admin hoặc người quản lý role khác";
const CREATE_ROLE_DENIED = `Cần quyền quản lý role (roles.manage) để tạo user với role khác ${DEFAULT_NEW_USER_ROLE}`;

const TARGET_SELECT = {
  id: true,
  role: true,
  locked: true,
  roleAssignments: { where: { role: { isAdmin: true } }, select: { roleId: true } },
} satisfies Prisma.UserSelect;
type Target = Prisma.UserGetPayload<{ select: typeof TARGET_SELECT }>;

const isAdminAccount = (user: Target) => user.role === "ADMIN" || user.roleAssignments.length > 0;

/** Nạp user đích; người gọi không phải ADMIN mà đích là tài khoản admin → ActionError. */
async function loadTarget(session: AuthSession, id: unknown, client: Prisma.TransactionClient = db): Promise<Target> {
  const target = await client.user.findUnique({ where: { id: assertId(id, "Mã user") }, select: TARGET_SELECT });
  if (!target) throw new ActionError(USER_NOT_FOUND);
  if (isAdminAccount(target) && !isSystemAdmin(session)) throw new ActionError(ADMIN_ONLY_TARGET);
  return target;
}

/** Đích là admin (enum) đang hoạt động và không còn admin hoạt động nào khác → ActionError. */
async function assertNotLastActiveAdmin(client: Prisma.TransactionClient, target: Target): Promise<void> {
  if (target.role !== "ADMIN" || target.locked) return;
  const others = await client.user.count({ where: { role: "ADMIN", locked: false, id: { not: target.id } } });
  if (others === 0) throw new ActionError(LAST_ADMIN);
}

/**
 * Đổi enum role của `target` sang `nextRole`: cần roles.manage; người không phải ADMIN không tự đổi role của mình.
 * Gửi lại đúng role hiện tại (form sửa luôn gửi role) không tính là đổi.
 */
async function assertCanChangeRole(session: AuthSession, target: Target, nextRole: string | undefined): Promise<void> {
  if (nextRole === undefined || nextRole === target.role) return;
  if (!(await can(session.user.id, "roles.manage"))) throw new ActionError(ROLE_CHANGE_DENIED);
  if (target.id === session.user.id && !isSystemAdmin(session)) throw new ActionError(SELF_ROLE_DENIED);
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
) {
  const sysRoles = await db.role.findMany({ where: { isSystem: true }, select: { id: true, key: true } });
  const byKey = new Map(sysRoles.map((r) => [r.key, r.id]));
  if (prevRole && prevRole !== newRole) {
    const prevKey = ENUM_ROLE_TO_KEY[prevRole as keyof typeof ENUM_ROLE_TO_KEY];
    const prevId = prevKey ? byKey.get(prevKey) : undefined;
    if (prevId) await db.userRoleAssignment.deleteMany({ where: { userId, roleId: prevId } });
  }
  const newId = byKey.get(ENUM_ROLE_TO_KEY[newRole]);
  if (newId) {
    await db.userRoleAssignment.upsert({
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
  createdAt: true,
  // Hồ sơ (/profile) — người tự cập nhật; bảng quản lý user hiện chức danh + liên hệ.
  avatarUrl: true,
  jobTitle: true,
  phone: true,
  contactEmail: true,
} satisfies Prisma.UserSelect;

export async function createUser(data: z.input<typeof createUserSchema>) {
  const session = await requirePermission("users.create");
  const validated = parseInput(createUserSchema, data);
  if (validated.role === "ADMIN" && !isSystemAdmin(session)) throw new ActionError(ADMIN_ONLY_ROLE);
  if (validated.role !== DEFAULT_NEW_USER_ROLE && !(await can(session.user.id, "roles.manage"))) {
    throw new ActionError(CREATE_ROLE_DENIED);
  }
  const hashedPassword = await hash(validated.password, 12);

  let user;
  try {
    user = await db.user.create({
      data: {
        name: validated.name,
        username: validated.username,
        password: hashedPassword,
        role: validated.role,
      },
      select: PUBLIC_USER_SELECT,
    });
  } catch (e) {
    if (isDuplicateUsername(e)) throw new ActionError("Tên đăng nhập đã tồn tại");
    throw e;
  }

  await syncEnumRoleAssignment(user.id, validated.role); // để /roles hiển thị role ngay
  revalidatePath("/users");
  revalidatePath("/roles");
  return user;
}

export async function updateUser(id: string, data: z.input<typeof updateUserSchema>) {
  const session = await requirePermission("users.edit");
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
      if (validated.role !== undefined && validated.role !== "ADMIN") await assertNotLastActiveAdmin(tx, target);
      const user = await tx.user.update({ where: { id: target.id }, data: updateData, select: PUBLIC_USER_SELECT });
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
}

export async function toggleLockUser(id: string) {
  const session = await requirePermission("users.edit");
  const userId = assertId(id, "Mã user");
  if (session.user.id === userId) throw new ActionError("Cannot lock yourself");

  const locked = await serializable(async (tx) => {
    const target = await loadTarget(session, userId, tx);
    if (!target.locked) await assertNotLastActiveAdmin(tx, target);
    await tx.user.update({ where: { id: target.id }, data: { locked: !target.locked } });
    return !target.locked;
  });
  revalidatePath("/users");
  return { locked };
}

export async function deleteUser(id: string) {
  const session = await requirePermission("users.delete");
  const userId = assertId(id, "Mã user");
  if (session.user.id === userId) throw new ActionError("Cannot delete yourself");

  const deleted = await serializable(async (tx) => {
    const target = await loadTarget(session, userId, tx);
    await assertNotLastActiveAdmin(tx, target);
    return tx.user.delete({ where: { id: target.id }, select: { id: true, avatarUrl: true } });
  });
  // Ảnh đại diện trên R2 không còn ai dùng (chỉ xoá object đúng tiền tố avatars/<userId>-).
  await deleteAvatarObject(ownedAvatarKey(deleted.id, deleted.avatarUrl));
  revalidatePath("/users");
}

const LIST_USER_SELECT = {
  ...PUBLIC_USER_SELECT,
  lastSeen: true,
  // Email công việc (hồ sơ nhân viên) — thay cho email liên hệ khi người dùng chưa điền ở /profile (OGS-147).
  employee: { select: { workEmail: true } },
} satisfies Prisma.UserSelect;

/** 1 dòng của danh sách người dùng. lastActiveAt / isAgent chỉ có khi người gọi là Admin (cột "Hoạt động" — OGS-147). */
export type UserListRow = Prisma.UserGetPayload<{ select: typeof PUBLIC_USER_SELECT }> & {
  /** Lần hoạt động cuối, ISO (người: heartbeat; agent: token / hồ sơ vai như Agent Hub); null = chưa bao giờ. */
  lastActiveAt?: string | null;
  /** Tài khoản agent (AGENT_WHERE) — hiện "Đang chạy / Tắt" thay cho Online. */
  isAgent?: boolean;
};

/** Lần thấy agent gần nhất theo luật Agent Hub (actions/agent-hub.ts): token còn hạn gọi OS hoặc báo hồ sơ vai. */
async function agentLastSeen(now: Date): Promise<Map<string, Date | null>> {
  const liveToken = { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
  const [bots, profiles] = await Promise.all([
    db.user.findMany({ where: AGENT_WHERE, select: { id: true, agentTokens: { where: liveToken, select: { lastUsedAt: true } } } }),
    db.agentRoleProfile.groupBy({ by: ["userId"], _max: { reportedAt: true } }),
  ]);
  const reported = new Map(profiles.map((p) => [p.userId, p._max.reportedAt]));
  return new Map(bots.map((b) => [b.id, latestDate([...b.agentTokens.map((t) => t.lastUsedAt), reported.get(b.id)])]));
}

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
      phone: null,
      contactEmail: null,
    }));
  }
  // Lần hoạt động cuối: CHỈ Admin (OGS-147) — người chỉ có users.view không nhận trường này.
  const agents = isSystemAdmin(session) ? await agentLastSeen(new Date()) : null;
  return rows.map(({ lastSeen, employee, ...u }) => {
    const row: UserListRow = { ...u, contactEmail: contactEmailOf(u.contactEmail, employee?.workEmail) };
    if (!agents) return row;
    const isAgent = agents.has(u.id);
    const at = isAgent ? agents.get(u.id) : lastSeen;
    return { ...row, isAgent, lastActiveAt: at?.toISOString() ?? null };
  });
}
