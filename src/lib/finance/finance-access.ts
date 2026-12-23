import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { can } from "@/lib/rbac/can";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { seedFinance } from "@/lib/finance/finance-seed";
import { FIN_MSG, type FinanceViewer } from "@/lib/finance/finance-model";

// Kiểm quyền Finance (OGS-69 mục 8). Server-only, KHÔNG "use server". Mọi trang / loader / action Finance gọi 1 hàm ở đây
// TRƯỚC khi đọc hay ghi — người không có quyền nhận lỗi, không có con số nào trong dữ liệu trả về.
//  - finance.view: xem /finance, các con số, chi tiết.
//  - finance.manage: tạo / sửa / xoá bản ghi, chặng thu, chốt / mở kỳ — có luôn quyền Xem.
//  - Admin hệ thống: có cả 2 qua bypass (can()).
// Tab "Hợp đồng & Thanh toán" của hồ sơ khách theo quyền space customer.finance.view — xem customer-finance.ts.

export type { FinanceViewer } from "@/lib/finance/finance-model";

export async function financeViewerOf(userId: string): Promise<FinanceViewer> {
  const [view, manage] = await Promise.all([can(userId, "finance.view"), can(userId, "finance.manage")]);
  return { userId, canView: view || manage, canManage: manage };
}

/** Cần finance.view (hoặc finance.manage) — không có thì ActionError (server chặn, kể cả gọi thẳng action). */
export async function requireFinanceView(): Promise<{ session: AuthSession; viewer: FinanceViewer }> {
  const session = await requireAuth();
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) throw new ActionError(FIN_MSG.forbidden);
  await ensureFinanceSeeded();
  return { session, viewer };
}

/** Cần finance.manage. */
export async function requireFinanceManage(): Promise<{ session: AuthSession; viewer: FinanceViewer }> {
  const result = await requireFinanceView();
  if (!result.viewer.canManage) throw new ActionError(FIN_MSG.forbidden);
  return result;
}

/**
 * OGS-202: xem 2 tab Bank Reconciliation + AR & AP Tracker (trang, API, loader) = quyền RIÊNG finance.recon.view (catalog cấp cho ceo,
 * v63_ceo, v63_fin, accountant) VÀ còn quyền xem Finance (để mở được /finance). Không suy theo tên vai trò.
 */
export async function canViewFinanceRecon(userId: string): Promise<boolean> {
  const [recon, viewer] = await Promise.all([can(userId, "finance.recon.view"), financeViewerOf(userId)]);
  return recon && viewer.canView;
}

/** Cần quyền xem 2 tab đối soát / công nợ — không có thì ActionError (máy chủ chặn, kể cả gọi thẳng). */
export async function requireFinanceRecon(): Promise<{ session: AuthSession; viewer: FinanceViewer }> {
  const result = await requireFinanceView();
  if (!(await can(result.session.user.id, "finance.recon.view"))) throw new ActionError(FIN_MSG.forbidden);
  return result;
}

let seeding: Promise<void> | null = null;

/**
 * Nạp quyền Finance + vai trò Kế toán + 4 Cost Center 1 lần / lần khởi động server (bản phát hành không chạy prisma/seed.ts).
 * Chạy lại an toàn (finance-seed.ts). Lỗi chỉ ghi log, lần sau thử lại.
 */
export function ensureFinanceSeeded(): Promise<void> {
  seeding ??= seedFinance(db)
    .then(() => undefined)
    .catch((err: unknown) => {
      console.error("[finance] nạp dữ liệu Finance lỗi", err);
      seeding = null;
    });
  return seeding;
}
