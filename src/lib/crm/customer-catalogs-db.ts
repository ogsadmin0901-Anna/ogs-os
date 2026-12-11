import { db } from "@/lib/db";
import { DEFAULT_INDUSTRIES, DEFAULT_PROFILE_STATUSES, defaultProfileStatusColor, defaultProfileStatusId } from "@/lib/crm/customer-catalog-model";

// Nạp sẵn danh mục Ngành / Trạng thái hồ sơ cho space CRM (OGS-57). File SQL prisma/sql/2026-12-08-ogs57-crm-customer-cus.sql
// nạp cho các space có sẵn; ở đây nạp khi space CRM còn TRỐNG danh mục (space mới tạo, hoặc chưa chạy file SQL) — cùng cách
// Stage khách hàng (ensureStages). Trạng thái chuẩn nạp kèm màu (OGS-124). skipDuplicates + unique(space, tên): 2 lượt cùng lúc không tạo trùng.
// KHÔNG phải server action (không "use server") — chỉ gọi từ code server đã kiểm quyền.

export async function ensureCustomerCatalogs(spaceId: string): Promise<void> {
  const [industries, statuses] = await Promise.all([
    db.crmIndustry.count({ where: { spaceId } }),
    db.crmProfileStatus.count({ where: { spaceId } }),
  ]);
  await Promise.all([
    industries === 0
      ? db.crmIndustry.createMany({ data: DEFAULT_INDUSTRIES.map((name, order) => ({ spaceId, name, order })), skipDuplicates: true })
      : null,
    statuses === 0
      ? db.crmProfileStatus.createMany({ data: DEFAULT_PROFILE_STATUSES.map((name, order) => ({ spaceId, name, order, color: defaultProfileStatusColor(name) })), skipDuplicates: true })
      : null,
  ]);
}

/** Trạng thái hồ sơ gán cho khách mới không chọn trạng thái (form, nhập Excel, nhập Sale Funnel): Pitching; danh mục trống → null. */
export async function defaultProfileStatusFor(spaceId: string): Promise<string | null> {
  await ensureCustomerCatalogs(spaceId);
  const statuses = await db.crmProfileStatus.findMany({
    where: { spaceId },
    select: { id: true, name: true, active: true },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  return defaultProfileStatusId(statuses);
}
