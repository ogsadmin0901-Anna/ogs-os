import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { TASK_AREA_MSG, cleanBrandName, sameBrandName } from "@/lib/tasks/task-area-model";

// Nhãn (brand) của khách — OGS-171. Ghi dùng chung cho nút "Thêm nhãn" của form Tạo việc và mục Nhãn ở hồ sơ khách.
// Tên không trùng trong 1 khách (không phân biệt hoa thường): kiểm trong giao dịch có khoá theo khách → 2 người thêm cùng lúc không ra 2 nhãn.
// Quyền kiểm ở nơi gọi (action). Server-only, KHÔNG "use server".

type Tx = Prisma.TransactionClient;

export interface CustomerBrandRow {
  id: string;
  name: string;
  archivedAt: Date | null;
}

async function lockCustomer(tx: Tx, customerId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`customer-brand:${customerId}`}))`;
}

async function sameName(tx: Tx, customerId: string, name: string, exceptId?: string) {
  const rows = await tx.customerBrand.findMany({ where: { customerId }, select: { id: true, name: true, archivedAt: true } });
  return rows.find((r) => r.id !== exceptId && sameBrandName(r.name, name)) ?? null;
}

/**
 * Thêm nhãn. Đã có nhãn cùng tên: đang ẩn → hiện lại; đang dùng → `reuse` (form Tạo việc) thì trả nhãn đó, không thì báo trùng.
 */
export async function addCustomerBrand(userId: string, customerId: string, rawName: unknown, opts: { reuse?: boolean } = { reuse: true }) {
  const cleaned = cleanBrandName(rawName);
  if ("error" in cleaned) throw new ActionError(cleaned.error);
  return db.$transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const existing = await sameName(tx, customerId, cleaned.name);
    if (existing?.archivedAt) {
      const row = await tx.customerBrand.update({ where: { id: existing.id }, data: { archivedAt: null }, select: { id: true, name: true } });
      return row;
    }
    if (existing) {
      if (!opts.reuse) throw new ActionError(TASK_AREA_MSG.brandDuplicate);
      return { id: existing.id, name: existing.name };
    }
    return tx.customerBrand.create({ data: { customerId, name: cleaned.name, createdById: userId }, select: { id: true, name: true } });
  });
}

/** Đổi tên nhãn (nhãn phải thuộc khách). */
export async function renameCustomerBrand(customerId: string, brandId: string, rawName: unknown): Promise<CustomerBrandRow> {
  const cleaned = cleanBrandName(rawName);
  if ("error" in cleaned) throw new ActionError(cleaned.error);
  return db.$transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const brand = await tx.customerBrand.findFirst({ where: { id: brandId, customerId }, select: { id: true } });
    if (!brand) throw new ActionError(TASK_AREA_MSG.brandNotFound);
    if (await sameName(tx, customerId, cleaned.name, brand.id)) throw new ActionError(TASK_AREA_MSG.brandDuplicate);
    return tx.customerBrand.update({ where: { id: brand.id }, data: { name: cleaned.name }, select: { id: true, name: true, archivedAt: true } });
  });
}

/** Ẩn / hiện lại nhãn. Việc cũ vẫn giữ nhãn đã ẩn; form Tạo việc không còn hiện nhãn này. */
export async function setCustomerBrandArchived(customerId: string, brandId: string, archived: boolean): Promise<CustomerBrandRow> {
  const brand = await db.customerBrand.findFirst({ where: { id: brandId, customerId }, select: { id: true } });
  if (!brand) throw new ActionError(TASK_AREA_MSG.brandNotFound);
  return db.customerBrand.update({
    where: { id: brand.id },
    data: { archivedAt: archived ? new Date() : null },
    select: { id: true, name: true, archivedAt: true },
  });
}

/** Mọi nhãn của khách (cả nhãn đã ẩn — hồ sơ khách), nhãn đang dùng trước. */
export async function listCustomerBrands(customerId: string): Promise<CustomerBrandRow[]> {
  return db.customerBrand.findMany({
    where: { customerId },
    select: { id: true, name: true, archivedAt: true },
    orderBy: [{ archivedAt: { sort: "desc", nulls: "first" } }, { name: "asc" }],
  });
}
