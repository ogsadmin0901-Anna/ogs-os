"use server";

// Danh mục Ngành + Trạng thái hồ sơ khách của space CRM (OGS-57) — làm theo mẫu Nhóm khách / Nguồn lead: theo space, đọc =
// thành viên space CRM, thêm / sửa / ẩn / sắp xếp / xoá = quản trị space CRM ("pipeline.manage", như Nguồn lead). Mục đang
// có khách thì không xoá được mà "Ngừng dùng". Luật thuần: src/lib/crm/customer-catalog-model.ts.

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess, canAccessSpace } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { requireSales } from "@/lib/sales/access";
import { CATALOG_LABELS, isDuplicateCatalogName, type CustomerCatalogKind } from "@/lib/crm/customer-catalog-model";
import { ensureCustomerCatalogs } from "@/lib/crm/customer-catalogs-db";
import { STATUS_COLOR_PATTERN } from "@/lib/crm/status-color-model";

export interface CustomerCatalogRow {
  id: string;
  name: string;
  active: boolean;
  order: number;
  /** Số khách đang dùng mục này. */
  customers: number;
  /** Màu chip — chỉ Trạng thái hồ sơ (OGS-124); null = chưa chọn (slate). Ngành luôn null. */
  color: string | null;
}

const kindSchema = z.enum(["industry", "profileStatus"], { error: "Danh mục không hợp lệ" });
const itemName = z.string({ error: "Tên không hợp lệ" }).trim().min(1, "Tên không được để trống").max(100, "Tên tối đa 100 ký tự");
// Màu chip (OGS-124): mã hex; null = bỏ màu (chip slate). Chỉ lưu cho Trạng thái hồ sơ — Ngành không có cột màu.
const itemColor = z.string({ error: "Màu không hợp lệ" }).trim().regex(STATUS_COLOR_PATTERN, "Màu không hợp lệ").nullable();
const createSchema = z.object({ spaceId: z.string().min(1).max(40), name: itemName, color: itemColor.optional() });
const updateSchema = z.object({ name: itemName.optional(), active: z.boolean().optional(), color: itemColor.optional() });

const duplicateMessage = (kind: CustomerCatalogKind) => `Đã có ${CATALOG_LABELS[kind].item} cùng tên trong space này — đặt tên khác`;
const notFoundMessage = (kind: CustomerCatalogKind) => `${CATALOG_LABELS[kind].title} không tồn tại hoặc bạn không có quyền`;

/**
 * Bảng của danh mục. 2 bảng cùng cột (id, spaceId, name, order, active, quan hệ customers) nên dùng chung 1 kiểu delegate.
 */
function table(kind: CustomerCatalogKind): typeof db.crmIndustry {
  return (kind === "industry" ? db.crmIndustry : db.crmProfileStatus) as unknown as typeof db.crmIndustry;
}

function rethrowDuplicate(kind: CustomerCatalogKind) {
  return (err: unknown): never => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(duplicateMessage(kind));
    throw err;
  };
}

async function loadManagedItem(kind: CustomerCatalogKind, id: unknown): Promise<{ id: string; spaceId: string }> {
  const session = await requireAuth();
  if (typeof id !== "string" || id.length === 0 || id.length > 40) throw new ActionError(notFoundMessage(kind));
  const item = await table(kind).findUnique({ where: { id }, select: { id: true, spaceId: true } });
  if (!item || !(await canAccessSpace(session, item.spaceId, "read"))) throw new ActionError(notFoundMessage(kind));
  await assertSpaceAccess(session, item.spaceId, "pipeline.manage");
  return item;
}

function revalidate(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Danh sách mục kèm số khách (trang Cài đặt) — thành viên space CRM xem được. Space còn trống → nạp giá trị mặc định. */
export async function listCustomerCatalog(kind: CustomerCatalogKind, spaceId: string): Promise<CustomerCatalogRow[]> {
  const k = parseInput(kindSchema, kind);
  const access = await requireSales(spaceId);
  await ensureCustomerCatalogs(access.spaceId);
  const args = {
    where: { spaceId: access.spaceId },
    select: { id: true, name: true, active: true, order: true, _count: { select: { customers: true } } },
    orderBy: [{ order: "asc" as const }, { name: "asc" as const }],
  };
  if (k === "profileStatus") {
    const rows = await db.crmProfileStatus.findMany({ ...args, select: { ...args.select, color: true } });
    return rows.map(({ _count, ...r }) => ({ ...r, customers: _count.customers }));
  }
  const rows = await table(k).findMany(args);
  return rows.map(({ _count, ...r }) => ({ ...r, customers: _count.customers, color: null }));
}

/** Thêm mục vào cuối danh sách; tên trùng trong space (không phân biệt hoa thường) bị chặn. */
export async function createCustomerCatalogItem(kind: CustomerCatalogKind, data: { spaceId: string; name: string; color?: string | null }): Promise<{ id: string }> {
  const k = parseInput(kindSchema, kind);
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, data?.spaceId, "pipeline.manage");
  await requireSales(spaceId);
  const d = parseInput(createSchema, data);
  const existing = await table(k).findMany({ where: { spaceId }, select: { id: true, name: true, order: true } });
  if (isDuplicateCatalogName(d.name, existing)) throw new ActionError(duplicateMessage(k));
  const last = existing.reduce((max, x) => Math.max(max, x.order), -1);
  const color = k === "profileStatus" && d.color ? d.color.toLowerCase() : undefined;
  const item = await table(k)
    .create({ data: { spaceId, name: d.name, order: last + 1, ...(color ? { color } : {}) }, select: { id: true } })
    .catch(rethrowDuplicate(k));
  revalidate(spaceId);
  return item;
}

/** Đổi tên / màu (chỉ Trạng thái hồ sơ) / Ngừng dùng (ẩn khỏi ô chọn, khách cũ vẫn giữ) / Dùng lại 1 mục. */
export async function updateCustomerCatalogItem(kind: CustomerCatalogKind, id: string, data: { name?: string; active?: boolean; color?: string | null }): Promise<void> {
  const k = parseInput(kindSchema, kind);
  const current = await loadManagedItem(k, id);
  const d = parseInput(updateSchema, data);
  if (d.name !== undefined) {
    const others = await table(k).findMany({ where: { spaceId: current.spaceId }, select: { id: true, name: true } });
    if (isDuplicateCatalogName(d.name, others, current.id)) throw new ActionError(duplicateMessage(k));
  }
  await table(k)
    .update({
      where: { id: current.id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.active !== undefined ? { active: d.active } : {}),
        ...(k === "profileStatus" && d.color !== undefined ? { color: d.color ? d.color.toLowerCase() : null } : {}),
      },
    })
    .catch(rethrowDuplicate(k));
  revalidate(current.spaceId);
}

/** Xoá chỉ khi chưa khách nào dùng — đang có khách thì "Ngừng dùng". Khách gắn vào đúng lúc xoá: khoá ngoại SET NULL. */
export async function deleteCustomerCatalogItem(kind: CustomerCatalogKind, id: string): Promise<void> {
  const k = parseInput(kindSchema, kind);
  const current = await loadManagedItem(k, id);
  const customers = await db.crmCustomer.count({ where: k === "industry" ? { industryId: current.id } : { profileStatusId: current.id } });
  if (customers > 0) {
    throw new ActionError(`${CATALOG_LABELS[k].title} đang có ${customers} khách — hãy chọn "Ngừng dùng" thay vì xoá`);
  }
  await table(k).delete({ where: { id: current.id } });
  revalidate(current.spaceId);
}

/** Sắp xếp lại: `orderedIds` = toàn bộ mục của space theo thứ tự mới. */
export async function reorderCustomerCatalog(kind: CustomerCatalogKind, spaceId: string, orderedIds: string[]): Promise<void> {
  const k = parseInput(kindSchema, kind);
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "pipeline.manage");
  const ids = parseInput(z.array(z.string().min(1).max(40)).max(200), orderedIds);
  const owned = await table(k).count({ where: { spaceId: sid, id: { in: ids } } });
  if (owned !== ids.length || new Set(ids).size !== ids.length) throw new ActionError("Danh sách đã thay đổi — tải lại trang");
  await db.$transaction(ids.map((itemId, order) => table(k).update({ where: { id: itemId }, data: { order } })));
  revalidate(sid);
}
