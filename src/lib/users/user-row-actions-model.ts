// Thao tác trên 1 dòng bảng Tài khoản (OGS-251): nút "Sửa" + menu "⋯". Giữ nguyên điều kiện ẩn / hiện của các nút cũ — chỉ để ẩn
// nút; máy chủ (actions/users) vẫn kiểm lại từng thao tác.

export type UserRowMenuAction = "salary" | "resetPassword" | "lock" | "unlock" | "delete";

export interface UserRowActionsInput {
  /** users.edit */
  canEdit: boolean;
  /** users.delete */
  canDelete: boolean;
  /** users.salary_grant (chỉ CEO). */
  canGrantSalary: boolean;
  /** Người xem là tài khoản Admin (chỉ Admin sửa / khoá / xoá được tài khoản Admin). */
  viewerIsAdmin: boolean;
  /** Dòng đang xem là chính người xem. */
  isSelf: boolean;
  /** Loại tài khoản của dòng (ADMIN, DEV, SYSTEM = bot…). */
  role: string;
  locked: boolean;
}

export interface UserRowActions {
  edit: boolean;
  /** Thứ tự hiện trong menu "⋯": Bật/Tắt xem lương, Đặt lại mật khẩu, Khoá / Mở khoá, Xoá (cuối). */
  menu: UserRowMenuAction[];
}

export function userRowActions(i: UserRowActionsInput): UserRowActions {
  const canManage = i.viewerIsAdmin || i.role !== "ADMIN";
  const bot = i.role === "SYSTEM";
  const menu: UserRowMenuAction[] = [];
  if (i.canGrantSalary && !bot) menu.push("salary");
  // OGS-236: bot (SYSTEM) không đăng nhập bằng mật khẩu.
  if (i.canEdit && canManage && !bot) menu.push("resetPassword");
  if (!i.isSelf && canManage && i.canEdit) menu.push(i.locked ? "unlock" : "lock");
  if (!i.isSelf && canManage && i.canDelete) menu.push("delete");
  return { edit: i.canEdit && canManage, menu };
}
