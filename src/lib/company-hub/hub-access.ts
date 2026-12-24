import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { getUserGrants } from "@/lib/rbac/can";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { hubViewerFromGrants, type HubViewer } from "@/lib/company-hub/hub-model";
import { getHubT } from "@/lib/company-hub/hub-locale";
import { seedCompanyHub } from "@/lib/company-hub/hub-seed";

// Kiểm quyền Company Hub (OGS-34 mục 8). Server-only, KHÔNG "use server". Mọi trang / loader / action Hub gọi 1 hàm ở đây TRƯỚC khi
// đọc hay ghi; điều kiện mức chia sẻ áp ở hub-store.ts.

export async function hubViewerOf(userId: string): Promise<HubViewer> {
  await ensureCompanyHubSeeded();
  return hubViewerFromGrants(userId, await getUserGrants(userId));
}

/** Cần companyHub.view — không có thì ActionError (kể cả gọi thẳng action). */
export async function requireHubView(): Promise<{ session: AuthSession; viewer: HubViewer }> {
  const session = await requireAuth();
  const viewer = await hubViewerOf(session.user.id);
  if (!viewer.canView) throw new ActionError((await getHubT()).t("errors.forbidden"));
  return { session, viewer };
}

/** Cần companyHub.manage. */
export async function requireHubManage(): Promise<{ session: AuthSession; viewer: HubViewer }> {
  const result = await requireHubView();
  if (!result.viewer.canManage) throw new ActionError((await getHubT()).t("errors.forbidden"));
  return result;
}

/** Cần companyHub.delete (OGS-252) — chỉ CEO (cũ, V6.3) và People; Admin không tự có. Gọi thẳng action không có quyền → lỗi. */
export async function requireHubDelete(): Promise<{ session: AuthSession; viewer: HubViewer }> {
  const result = await requireHubView();
  if (!result.viewer.canDelete) throw new ActionError((await getHubT()).t("errors.forbidden"));
  return result;
}

let seeding: Promise<void> | null = null;

/**
 * Nạp quyền Hub + 3 bài hướng dẫn 1 lần / lần khởi động server (bản phát hành không chạy prisma/seed.ts). Chạy lại an toàn
 * (hub-seed.ts). Lỗi chỉ ghi log, lần sau thử lại.
 */
export function ensureCompanyHubSeeded(): Promise<void> {
  seeding ??= seedCompanyHub(db)
    .then(() => undefined)
    .catch((err: unknown) => {
      console.error("[company-hub] nạp dữ liệu Company Hub lỗi", err);
      seeding = null;
    });
  return seeding;
}
