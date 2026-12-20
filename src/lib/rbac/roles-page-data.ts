import "server-only";
import { getRolesWithMatrix, getUsersWithRoles } from "@/actions/roles";
import { getMyPermissionKeys, isAdminUser } from "@/lib/rbac/can";
import type { AuthSession } from "@/lib/require-auth";
import { ensureFinanceSeeded } from "@/lib/finance/finance-access";
import { ensureCommerceSeeded } from "@/lib/commerce/commerce-access";
import { ensureDataHubSeeded } from "@/lib/data-hub/data-hub-access";

// Dữ liệu màn "Vai trò & phân quyền" — dùng chung cho /roles (menu người dùng) và tab Phân quyền ở 06 Nhân sự (/hr/roles, OGS-87).
// Quyền kiểm ở máy chủ: không có roles.view → null (trang tự chuyển hướng). Sửa (canManage) theo roles.manage — các action sửa ở
// src/actions/roles.ts tự kiểm lại roles.manage, nên HR (chỉ roles.view) gọi thẳng vẫn bị từ chối.

export async function loadRolesPageData(session: AuthSession) {
  const perms = await getMyPermissionKeys(session.user.id);
  if (!perms.includes("roles.view")) return null;
  // Quyền Finance + vai trò "Kế toán" (OGS-69) có sẵn trong ma trận trước khi ai mở /finance (chạy 1 lần / lần khởi động).
  // Quyền Commerce (OGS-80 / OGS-81) và Data Hub (OGS-83) có sẵn trong ma trận trước khi ai mở trang của chúng.
  await Promise.all([ensureFinanceSeeded(), ensureCommerceSeeded(), ensureDataHubSeeded()]);

  // getUsersWithRoles cần users.view → chỉ gọi khi có quyền, tránh throw làm crash trang
  // cho role chỉ có roles.view (phần "gán role cho user" ẩn — vd HR ở tab Phân quyền).
  const canViewUsers = perms.includes("users.view");
  const [data, users, roleAdmin] = await Promise.all([
    getRolesWithMatrix(),
    canViewUsers ? getUsersWithRoles() : Promise.resolve([]),
    isAdminUser(session.user.id),
  ]);
  return {
    roles: data.roles,
    permissions: data.permissions,
    users,
    canManage: perms.includes("roles.manage"),
    canViewUsers,
    currentUserId: session.user.id,
    isAdmin: session.user.role === "ADMIN",
    /** OGS-127: Admin hệ thống (enum ADMIN hoặc role isAdmin) — đổi tên / màu / mô tả, xoá role. Máy chủ kiểm lại (requireRoleAdmin). */
    canEditRoleInfo: roleAdmin,
    /** OGS-168: CEO (users.salary_grant) — người duy nhất gán / gỡ vai trò CEO và bật / tắt quyền cấp lương. Máy chủ kiểm lại. */
    isCeo: perms.includes("users.salary_grant"),
  };
}
