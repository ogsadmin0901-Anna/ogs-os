import "server-only";
import { getAllUsers } from "@/actions/users";
import { getMyPermissions } from "@/actions/roles";
import { isSystemAdmin } from "@/lib/permissions";
import type { AuthSession } from "@/lib/require-auth";
import { isV63RoleEditor } from "@/lib/users/v63-role-editor";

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
    // OGS-219: ô "Vai trò V6.3" — đổi được: Admin hoặc CEO (cũ / V6.3); còn lại chỉ xem. Lựa chọn CEO: chỉ CEO (giữ quyền cấp lương,
    // cùng luật máy chủ ceoOnlyV63RoleBlock) — Admin chưa là CEO thấy mờ.
    canEditV63Role: await isV63RoleEditor(session.user.id, session.user.role),
    canAssignV63Ceo: perms.includes("users.salary_grant"),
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
