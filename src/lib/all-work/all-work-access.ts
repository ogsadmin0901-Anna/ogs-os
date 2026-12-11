import "server-only";
import { redirect } from "next/navigation";
import { ActionError } from "@/lib/action-error";
import { auth } from "@/lib/auth";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import type { AuthzSession } from "@/lib/authz";

// Cổng quyền DUY NHẤT của "Tất cả việc" (OGS-141): màn danh sách, server action danh sách, trang chi tiết chỉ xem, phạm vi "Toàn công ty"
// ở Việc của tôi và thẻ "Việc chưa gán người" ở Tổng quan CEO đều gọi đây trước khi đọc dữ liệu.
// Luật: Admin hệ thống (enum ADMIN / role isAdmin — bypass của can()) hoặc vai trò có quyền "work_items.view_all" (mặc định vai trò CEO).
// CHỈ mở quyền XEM qua các lối riêng này — không đổi readableWorkItemWhere / loadVisibleWorkItem (hàm kiểm dùng chung ~115 chỗ gọi),
// không mở trang space, không đổi quyền sửa / xoá / bình luận.

export const ALL_WORK_PERMISSION: PermissionKey = "work_items.view_all";
export const ALL_WORK_DENIED = "Bạn không có quyền xem tất cả việc";

/** Người đăng nhập xem được mọi việc (chỉ xem) không. Không throw. */
export async function canViewAllWorkItems(session: Pick<AuthzSession, "user">): Promise<boolean> {
  return can(session.user.id, ALL_WORK_PERMISSION);
}

/** Server action: chưa đăng nhập / khoá → lỗi của requireAuth; thiếu quyền → ActionError(ALL_WORK_DENIED), không trả dữ liệu. */
export async function requireAllWorkViewer(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await canViewAllWorkItems(session))) throw new ActionError(ALL_WORK_DENIED);
  return session;
}

/** Trang: chưa đăng nhập → /login; không có quyền → về trang chính (Việc của tôi), không nạp gì. */
export async function allWorkPageSession(): Promise<AuthSession> {
  const raw = await auth();
  if (!raw?.user?.id) redirect("/login");
  const session = await requireAuth();
  if (!(await canViewAllWorkItems(session))) redirect(MY_WORK_HREF);
  return session;
}
