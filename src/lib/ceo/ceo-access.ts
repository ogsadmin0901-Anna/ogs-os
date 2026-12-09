import "server-only";
import { ActionError } from "@/lib/action-error";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import { CEO_DENIED, CEO_PERMISSION } from "@/lib/ceo/ceo-overview-model";

// Cổng quyền DUY NHẤT của Tổng quan CEO (OGS-36): trang, danh sách chung và Xuất CSV đều gọi đây trước khi đọc dữ liệu.
// Admin hệ thống luôn qua (bypass của can()); người khác cần quyền "Xem Tổng quan CEO" gán qua Vai trò.

/** Server action: chưa đăng nhập / khoá → lỗi của requireAuth; thiếu quyền → ActionError(CEO_DENIED), không trả dữ liệu. */
export async function requireCeoViewer(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await can(session.user.id, CEO_PERMISSION))) throw new ActionError(CEO_DENIED);
  return session;
}

/** Trang: chưa đăng nhập → /login; `allowed` = có quyền xem (không có → trang hiện màn "Không có quyền", không nạp dữ liệu). */
export async function ceoPageAccess(): Promise<{ session: AuthSession; allowed: boolean }> {
  const raw = await auth();
  if (!raw?.user?.id) redirect("/login");
  const session = await requireAuth();
  return { session, allowed: await can(session.user.id, CEO_PERMISSION) };
}
