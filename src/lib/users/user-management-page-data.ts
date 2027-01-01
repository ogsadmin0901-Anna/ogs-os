import "server-only";
import { getAllUsers } from "@/actions/users";
import { getMyPermissions } from "@/actions/roles";
import { agentRoleOf } from "@/lib/agent-training/hub";
import { isSystemAdmin } from "@/lib/permissions";
import type { AuthSession } from "@/lib/require-auth";
import { agentReportedRoles } from "@/lib/users/agent-last-seen";
import { sortSystemAccounts, splitAccounts, type SystemAccountRow } from "@/lib/users/system-accounts-model";
import { isV63RoleEditor } from "@/lib/users/v63-role-editor";
import { canManageAiConnections, loadAiConnectionsByUser } from "@/lib/mcp/ai-connections-server";
import { canManageLoginSessions, loadOpenLoginSessions } from "@/lib/users/login-session-admin";

// Dữ liệu màn Tài khoản (OGS-168) — dùng chung cho /users và tab "Tài khoản & quyền" của People (/hr/accounts — OGS-204).
// Cần users.view (Admin luôn có): không có → null (trang tự chuyển hướng). Cờ nút chỉ để hiện / ẩn — action tự kiểm lại ở máy chủ.
// OGS-421: tách Bot / tài khoản hệ thống sang mục "Tài khoản hệ thống" (/hr/accounts/system) — danh sách Người dùng chỉ còn người thật;
// cột "Hoạt động gần nhất" hiện cho mọi người mở được màn (trước chỉ Admin).

export async function loadUserManagementData(session: AuthSession, opts: { withAiConnections?: boolean } = {}) {
  const perms = await getMyPermissions();
  if (!perms.includes("users.view")) return null;
  const { people, system } = splitAccounts(await getAllUsers());
  // Nút Thêm / Sửa / Khoá / Xoá + ô đổi role (roles.manage hoặc users.role — OGS-168) + nút bật / tắt quyền xem lương (chỉ CEO —
  // users.salary_grant).
  const permissions = {
    canCreate: perms.includes("users.create"),
    canEdit: perms.includes("users.edit"),
    canDelete: perms.includes("users.delete"),
    canChangeRole: perms.includes("roles.manage") || perms.includes("users.role"),
    canGrantSalary: perms.includes("users.salary_grant"),
    // OGS-219: ô "Vai trò V6.3" — đổi được: Admin hoặc CEO (cũ / V6.3); còn lại chỉ xem. Lựa chọn CEO: chỉ CEO (giữ quyền cấp lương,
    // cùng luật máy chủ ceoOnlyV63RoleBlock) — Admin chưa là CEO thấy mờ.
    canEditV63Role: await isV63RoleEditor(session.user.id, session.user.role),
    canAssignV63Ceo: perms.includes("users.salary_grant"),
  };
  const isAdmin = isSystemAdmin(session);
  // OGS-435: phần "Kết nối AI" (chip, bộ lọc, khối trong khung chi tiết) — chỉ CEO V6.3; người khác không nhận dữ liệu (null = ẩn hết).
  const aiConnections = opts.withAiConnections !== false && (await canManageAiConnections(session.user.id)) ? await loadAiConnectionsByUser() : null;
  // OGS-436: phần "Phiên đăng nhập" (cột, bộ lọc, khối trong khung chi tiết) — cùng luật chỉ CEO V6.3; người khác nhận null (ẩn hết).
  const loginSessions =
    opts.withAiConnections !== false && (await canManageLoginSessions(session.user.id)) ? await loadOpenLoginSessions(session.loginSessionId) : null;
  return {
    isAdmin,
    /** Bot / tài khoản hệ thống (OGS-421) — cho mục Tài khoản hệ thống. */
    system,
    /** Props của <UserManagement />. */
    props: {
      users: people,
      currentUserId: session.user.id,
      permissions,
      aiConnections,
      loginSessions,
      showActivity: true,
      // Mốc tính Online lúc tải trang (bảng tự làm mới mỗi phút — OGS-147).
      serverNow: new Date().getTime(),
    },
  };
}

/** Mục "Tài khoản hệ thống" (OGS-421): cùng quyền với màn Người dùng (users.view). Không có token / secret trong dữ liệu trả. */
export async function loadSystemAccountsData(session: AuthSession) {
  const data = await loadUserManagementData(session, { withAiConnections: false });
  if (!data) return null;
  const reported = await agentReportedRoles(data.system.filter((u) => u.isAgent).map((u) => u.id));
  const rows: SystemAccountRow[] = data.system.map((u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    v63Roles: u.v63Roles ?? [],
    accountStatus: u.accountStatus as SystemAccountRow["accountStatus"],
    isAgent: !!u.isAgent,
    botRole: u.isAgent || u.role === "SYSTEM" ? agentRoleOf({ username: u.username, avatarUrl: u.avatarUrl }, reported.get(u.id) ?? []) : null,
    lastRunAt: u.lastActiveAt ?? null,
  }));
  return {
    isAdmin: data.isAdmin,
    rows: sortSystemAccounts(rows),
    currentUserId: session.user.id,
    canEdit: data.props.permissions.canEdit,
  };
}
