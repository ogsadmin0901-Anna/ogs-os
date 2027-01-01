// API quản lý tài khoản (OGS-168: /api/users…, /api/reassign-queue) — THUẦN, test ở users-api-model.test.ts.
// Route gọi lại server action (src/actions/users.ts) nên cùng kiểm quyền với màn hình; ở đây chỉ đổi câu lỗi ActionError → mã HTTP.

import { ACCOUNT_MSG } from "@/lib/users/account-status-model";
import { REASSIGN_MSG } from "@/lib/users/reassign-model";
import { ADMIN_ONLY_ROLE_INFO, ADMIN_ROLE_ONLY, CEO_ONLY_GRANT, SELF_PERMISSION_DENIED, SELF_USER_PERMISSION_DENIED } from "@/lib/rbac/role-admin-model";
import { V63_ROLE_EDIT_DENIED } from "@/lib/users/v63-role-field-model";

/**
 * Câu lỗi "không có quyền" (403) — ngoài các câu bắt đầu bằng "Permission denied" của requirePermission. OGS-421: cũng là danh sách câu
 * "bị từ chối vì không có quyền" để ghi nhật ký access.denied (src/lib/audit/denied-guard.ts).
 */
export const PERMISSION_DENIAL_MESSAGES: ReadonlySet<string> = new Set<string>([
  ACCOUNT_MSG.salaryDenied,
  ACCOUNT_MSG.reassignDenied,
  ACCOUNT_MSG.adminOnlyRole,
  ACCOUNT_MSG.adminOnlyTarget,
  ACCOUNT_MSG.roleChangeDenied,
  ACCOUNT_MSG.selfRoleDenied,
  ACCOUNT_MSG.createRoleDenied,
  ACCOUNT_MSG.sensitiveLoginDenied,
  CEO_ONLY_GRANT,
  V63_ROLE_EDIT_DENIED,
  ADMIN_ROLE_ONLY,
  ADMIN_ONLY_ROLE_INFO,
  SELF_PERMISSION_DENIED,
  SELF_USER_PERMISSION_DENIED,
]);

const NOT_FOUND = new Set<string>(["User not found", REASSIGN_MSG.notFound]);

const CONFLICT = new Set<string>(["Tên đăng nhập đã tồn tại", REASSIGN_MSG.alreadyDone, REASSIGN_MSG.taskTaken, ACCOUNT_MSG.deleteHasHistory]);

/** Mã HTTP cho câu lỗi nghiệp vụ: 401 chưa đăng nhập / bị khóa, 403 thiếu quyền, 404 không thấy, 409 trùng / đã xử lý, 400 còn lại. */
export function apiStatusOf(message: string): 400 | 401 | 403 | 404 | 409 {
  if (message === "Unauthorized" || message === "Account is locked") return 401;
  if (message.startsWith("Permission denied") || PERMISSION_DENIAL_MESSAGES.has(message)) return 403;
  if (NOT_FOUND.has(message)) return 404;
  if (CONFLICT.has(message)) return 409;
  return 400;
}
