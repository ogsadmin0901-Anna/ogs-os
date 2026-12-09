"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess, canAccessSpace, securityLevelWhere } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { requireSales } from "@/lib/sales/access";

// Danh mục Service Category của deal (OGS-60) — theo space CRM, như Nguồn lead: đọc = thành viên space CRM; thêm / sửa /
// sắp xếp / ngừng dùng / xoá = "pipeline.manage" (mặc định Owner / Quản lý). Đang có deal dùng thì chỉ ngừng dùng, không xoá.

export interface ServiceCategoryRow {
  id: string;
  name: string;
  active: boolean;
  order: number;
  /** Số deal (xem được) đang dùng. */
  deals: number;
}

const nameSchema = z.string({ error: "Tên không hợp lệ" }).trim().min(1, "Nhập tên Service Category").max(100, "Tên tối đa 100 ký tự");
const createSchema = z.strictObject({ spaceId: z.string().min(1).max(40), name: nameSchema });
const updateSchema = z.strictObject({ name: nameSchema.optional(), active: z.boolean().optional() });

const DUPLICATE = "Đã có Service Category cùng tên trong space này";
const NOT_FOUND = "Service Category không tồn tại hoặc bạn không có quyền";

function rethrowDuplicate(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(DUPLICATE);
  throw err;
}

async function loadManaged(id: unknown): Promise<{ id: string; spaceId: string }> {
  const session = await requireAuth();
  if (typeof id !== "string" || id.length === 0 || id.length > 40) throw new ActionError(NOT_FOUND);
  const row = await db.crmServiceCategory.findUnique({ where: { id }, select: { id: true, spaceId: true } });
  if (!row || !(await canAccessSpace(session, row.spaceId, "read"))) throw new ActionError(NOT_FOUND);
  await assertSpaceAccess(session, row.spaceId, "pipeline.manage");
  return row;
}

/** Danh mục kèm số deal đang dùng (trang Cài đặt + ô chọn của form deal). */
export async function listServiceCategories(spaceId: string): Promise<ServiceCategoryRow[]> {
  const access = await requireSales(spaceId);
  const rows = await db.crmServiceCategory.findMany({
    where: { spaceId: access.spaceId },
    select: { id: true, name: true, active: true, order: true, _count: { select: { deals: { where: securityLevelWhere(access.userId) } } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  return rows.map(({ _count, ...r }) => ({ ...r, deals: _count.deals }));
}

export async function createServiceCategory(data: { spaceId: string; name: string }): Promise<{ id: string }> {
  const session = await requireAuth();
  const d = parseInput(createSchema, data);
  const spaceId = await assertSpaceAccess(session, d.spaceId, "pipeline.manage");
  await requireSales(spaceId);
  const max = await db.crmServiceCategory.aggregate({ where: { spaceId }, _max: { order: true } });
  const row = await db.crmServiceCategory
    .create({ data: { spaceId, name: d.name, order: (max._max.order ?? -1) + 1 }, select: { id: true } })
    .catch(rethrowDuplicate);
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return row;
}

export async function updateServiceCategory(id: string, data: { name?: string; active?: boolean }): Promise<void> {
  const current = await loadManaged(id);
  const d = parseInput(updateSchema, data);
  await db.crmServiceCategory.update({ where: { id: current.id }, data: d }).catch(rethrowDuplicate);
  revalidatePath(`/spaces/${current.spaceId}`, "layout");
}

/** Xoá chỉ khi chưa deal nào dùng — đang dùng thì "Ngừng dùng". */
export async function deleteServiceCategory(id: string): Promise<void> {
  const current = await loadManaged(id);
  const used = await db.workItem.count({ where: { serviceCategoryId: current.id } });
  if (used > 0) throw new ActionError(`Service Category đang có ${used} deal dùng — hãy chọn "Ngừng dùng" thay vì xoá`);
  await db.crmServiceCategory.delete({ where: { id: current.id } });
  revalidatePath(`/spaces/${current.spaceId}`, "layout");
}

export async function reorderServiceCategories(spaceId: string, orderedIds: string[]): Promise<void> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "pipeline.manage");
  const ids = parseInput(z.array(z.string().min(1).max(40)).max(200), orderedIds);
  const owned = await db.crmServiceCategory.count({ where: { spaceId: sid, id: { in: ids } } });
  if (owned !== ids.length) throw new ActionError(NOT_FOUND);
  await db.$transaction(ids.map((id, order) => db.crmServiceCategory.update({ where: { id }, data: { order } })));
  revalidatePath(`/spaces/${sid}`, "layout");
}
