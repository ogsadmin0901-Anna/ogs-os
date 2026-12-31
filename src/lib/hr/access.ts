import "server-only";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref, HR_DENIED } from "@/lib/rbac/project-gate-model";
import { canEnterPeopleArea, canManageHr, type HrNavAccess } from "@/lib/hr/people-nav-model";
import { canAccessSalary } from "@/lib/hr/salary-server";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { HR_MSG, type HrViewer } from "@/lib/hr/hr-model";
import { seedHr } from "@/lib/hr/seed";
import { canSeeWorkingFiles } from "@/lib/working-files/working-file-server";
import { canOpenPeopleHome } from "@/lib/hr/people-home-model";

// Kiểm quyền Nhân sự (OGS-13 mục 8). Server-only, KHÔNG "use server". Mọi action / trang /hr gọi 1 hàm ở đây trước khi đọc / ghi.
//  - Ai đăng nhập cũng xem được S1 (NV Thử việc / Đang làm), tab Tổng quan / Công việc / Phân công.
//  - hr.manage (HR Admin + admin hệ thống): xem NV nghỉ việc, lọc loại HĐ, xuất Excel, thêm / sửa, danh mục.
//  - Cá nhân / Hợp đồng / Lịch sử: hr.manage + chính chủ (canViewSensitive + filterSensitive ở hr-model).
//  - OGS-146 (Anna chốt 11/12): cả khu 06 (danh sách, sơ đồ tổ chức, danh mục, phân quyền, hồ sơ NGƯỜI KHÁC) cần "hr.view" hoặc
//    "hr.manage" (canViewHrArea — bot không bị chặn). Nhân viên không có → chỉ xem hồ sơ của chính mình (/profile, /hr/employees/<mình>).
//  - OGS-204 (People 5 tab): người có vai trò V6.3 cần thêm "people.view" — thiếu thì mất cả quyền vào khu lẫn hr.manage / lương
//    (people-nav-model.ts). Người dùng cũ (không có vai V6.3) giữ nguyên luật trên.

export type { HrViewer } from "@/lib/hr/hr-model";

export async function viewerOf(session: AuthSession): Promise<HrViewer> {
  return { userId: session.user.id, canManage: canManageHr(await getUserGrants(session.user.id)) };
}

/** Người gọi đã đăng nhập + cờ hr.manage. */
export async function requireHrViewer(): Promise<{ session: AuthSession; viewer: HrViewer }> {
  const session = await requireAuth();
  await ensureHrSeeded();
  return { session, viewer: await viewerOf(session) };
}

/** Người gọi vào được khu Nhân sự / People (canViewHrArea + vai V6.3 cần people.view — OGS-204). */
export async function canViewHrDirectory(userId: string): Promise<boolean> {
  return canEnterPeopleArea(await getUserGrants(userId));
}

/** Cờ dựng thanh 8 tab People (OGS-204, OGS-416). Trang con vẫn tự kiểm lại quyền của mình. */
export async function loadHrNavAccess(session: AuthSession, viewer: HrViewer): Promise<HrNavAccess> {
  const [grants, canSalary, canFiles] = await Promise.all([
    getUserGrants(session.user.id),
    canAccessSalary(session.user.id),
    canSeeWorkingFiles(session),
  ]);
  return {
    canManage: viewer.canManage,
    canViewRoles: hasPermission(grants, "roles.view"),
    canViewUsers: hasPermission(grants, "users.view"),
    canReassign: hasPermission(grants, "users.reassign"),
    canSalary,
    canFiles,
    canOverview: canOpenPeopleHome(grants),
  };
}

/** Cần quyền vào khu Nhân sự & Phân quyền — không có thì ActionError(HR_DENIED) (server chặn, kể cả gọi thẳng action). */
export async function requireHrDirectory(): Promise<{ session: AuthSession; viewer: HrViewer }> {
  const result = await requireHrViewer();
  if (!(await canViewHrDirectory(result.session.user.id))) throw new ActionError(HR_DENIED);
  return result;
}

/** Trang /hr/*: như requireHrDirectory, nhưng thiếu quyền (gõ thẳng URL) → về Trang chủ kèm thông báo "Không có quyền". */
export async function requireHrDirectoryPage(): Promise<{ session: AuthSession; viewer: HrViewer }> {
  const result = await requireHrViewer();
  if (!(await canViewHrDirectory(result.session.user.id))) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  return result;
}

/** Cần hr.manage — không có thì ActionError (server chặn, kể cả gọi thẳng action). */
export async function requireHrManage(): Promise<{ session: AuthSession; viewer: HrViewer }> {
  const result = await requireHrViewer();
  if (!result.viewer.canManage) throw new ActionError(HR_MSG.forbidden);
  return result;
}

let seeding: Promise<void> | null = null;

/**
 * Nạp dữ liệu Nhân sự (quyền + vai trò HR Admin, ngành / kênh mặc định, hồ sơ cho User người thật) 1 lần / lần khởi động server —
 * bản phát hành không chạy prisma/seed.ts nên trang /hr tự lo. Chạy lại an toàn (src/lib/hr/seed.ts). Lỗi chỉ ghi log, lần sau thử lại.
 */
export function ensureHrSeeded(): Promise<void> {
  seeding ??= seedHr(db)
    .then(() => undefined)
    .catch((err: unknown) => {
      console.error("[hr] nạp dữ liệu nhân sự lỗi", err);
      seeding = null;
    });
  return seeding;
}
