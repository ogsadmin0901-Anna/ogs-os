import "server-only";
import { getAllUsers } from "@/actions/users";
import { getMyPermissions } from "@/actions/roles";
import { isSystemAdmin } from "@/lib/permissions";
import type { AuthSession } from "@/lib/require-auth";

// Dữ liệu màn Tài khoản (OGS-168) — dùng chung cho /users và tab "Tài khoản & quyền" của People (/hr/accounts — OGS-204).
// Cần users.view (Admin luôn có): không có → null (trang tự chuyển hướng). Cờ nút chỉ để hiện / ẩn — action tự kiểm lại ở máy chủ.

export async function loadUserManagementData(session: AuthSession) {
  const perms = await getMyPermissions();
  if (!perms.includes("users.view")) return null;
  const users = await getAllUsers();
  // Nút Thêm / Sửa / Khoá / Xoá + ô đổi role (roles.manage hoặc users.role — OGS-168) + nút bật / tắt quyền xem lương (chỉ CEO —
  // users.salary_grant).
  const permissions = {
    canCreate: perms.includes("users.create"),
    canEdit: perms.includes("users.edit"),
    canDelete: perms.includes("users.delete"),
    canChangeRole: perms.includes("roles.manage") || perms.includes("users.role"),
    canGrantSalary: perms.includes("users.salary_grant"),
  };
  const isAdmin = isSystemAdmin(session);
  return {
    isAdmin,
    /** Props của <UserManagement />. */
    props: {
      users,
      currentUserId: session.user.id,
      permissions,
      showActivity: isAdmin,
      // Mốc tính Online lúc tải trang (bảng tự làm mới mỗi phút — OGS-147).
      serverNow: new Date().getTime(),
    },
  };
}
