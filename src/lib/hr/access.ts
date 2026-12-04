import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { can } from "@/lib/rbac/can";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { HR_MSG, type HrViewer } from "@/lib/hr/hr-model";
import { seedHr } from "@/lib/hr/seed";

// Kiểm quyền Nhân sự (OGS-13 mục 8). Server-only, KHÔNG "use server". Mọi action / trang /hr gọi 1 hàm ở đây trước khi đọc / ghi.
//  - Ai đăng nhập cũng xem được S1 (NV Thử việc / Đang làm), tab Tổng quan / Công việc / Phân công.
//  - hr.manage (HR Admin + admin hệ thống): xem NV nghỉ việc, lọc loại HĐ, xuất Excel, thêm / sửa, danh mục.
//  - Cá nhân / Hợp đồng / Lịch sử: hr.manage + chính chủ (canViewSensitive + filterSensitive ở hr-model).

export type { HrViewer } from "@/lib/hr/hr-model";

export async function viewerOf(session: AuthSession): Promise<HrViewer> {
  return { userId: session.user.id, canManage: await can(session.user.id, "hr.manage") };
}

/** Người gọi đã đăng nhập + cờ hr.manage. */
export async function requireHrViewer(): Promise<{ session: AuthSession; viewer: HrViewer }> {
  const session = await requireAuth();
  await ensureHrSeeded();
  return { session, viewer: await viewerOf(session) };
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
