"use server";

// Danh mục Nhóm khách hàng của space CRM (EXC-2176) — làm theo mẫu Nguồn lead (crm-leads.ts): theo space, quyền sửa
// "pipeline.manage", nhóm đang có khách thì không xoá được mà "Ngừng dùng". Luật thuần: src/lib/crm/customer-group-model.ts.

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess, canAccessSpace } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { requireSales } from "@/lib/sales/access";
import { isDuplicateGroupName } from "@/lib/crm/customer-group-model";

export interface CustomerGroupRow {
  id: string;
  name: string;
  active: boolean;
  order: number;
  /** Số khách đang thuộc nhóm. */
  customers: number;
}

const groupName = z.string({ error: "Tên nhóm không hợp lệ" }).trim().min(1, "Tên nhóm không được để trống").max(100, "Tên nhóm tối đa 100 ký tự");
const createSchema = z.object({ spaceId: z.string().min(1).max(40), name: groupName });
const updateSchema = z.object({ name: groupName.optional(), active: z.boolean().optional() });

const DUPLICATE_GROUP = "Đã có nhóm khách cùng tên trong space này — đặt tên khác";
const GROUP_NOT_FOUND = "Nhóm khách không tồn tại hoặc bạn không có quyền";

function rethrowDuplicate(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(DUPLICATE_GROUP);
  throw err;
}

async function loadManagedGroup(id: unknown): Promise<{ id: string; spaceId: string }> {
  const session = await requireAuth();
  if (typeof id !== "string" || id.length === 0 || id.length > 40) throw new ActionError(GROUP_NOT_FOUND);
  const group = await db.crmCustomerGroup.findUnique({ where: { id }, select: { id: true, spaceId: true } });
  if (!group || !(await canAccessSpace(session, group.spaceId, "read"))) throw new ActionError(GROUP_NOT_FOUND);
  await assertSpaceAccess(session, group.spaceId, "pipeline.manage");
  return group;
}

function revalidate(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Danh sách nhóm kèm số khách (trang Cài đặt) — thành viên space CRM xem được. */
export async function listCustomerGroups(spaceId: string): Promise<CustomerGroupRow[]> {
  const access = await requireSales(spaceId);
  const rows = await db.crmCustomerGroup.findMany({
    where: { spaceId: access.spaceId },
    select: { id: true, name: true, active: true, order: true, _count: { select: { customers: true } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  return rows.map(({ _count, ...r }) => ({ ...r, customers: _count.customers }));
}

/** Thêm nhóm vào cuối danh sách; tên trùng trong space (không phân biệt hoa thường) bị chặn. */
export async function createCustomerGroup(data: { spaceId: string; name: string }): Promise<{ id: string }> {
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, data?.spaceId, "pipeline.manage");
  await requireSales(spaceId);
  const d = parseInput(createSchema, data);
  const existing = await db.crmCustomerGroup.findMany({ where: { spaceId }, select: { id: true, name: true, order: true } });
  if (isDuplicateGroupName(d.name, existing)) throw new ActionError(DUPLICATE_GROUP);
  const last = existing.reduce((max, g) => Math.max(max, g.order), -1);
  const group = await db.crmCustomerGroup
    .create({ data: { spaceId, name: d.name, order: last + 1 }, select: { id: true } })
    .catch(rethrowDuplicate);
  revalidate(spaceId);
  return group;
}

/** Đổi tên / Ngừng dùng / Dùng lại 1 nhóm. Ngừng dùng: ẩn khỏi ô chọn nhóm, khách cũ vẫn giữ nhóm. */
export async function updateCustomerGroup(id: string, data: { name?: string; active?: boolean }): Promise<void> {
  const current = await loadManagedGroup(id);
  const d = parseInput(updateSchema, data);
  if (d.name !== undefined) {
    const others = await db.crmCustomerGroup.findMany({ where: { spaceId: current.spaceId }, select: { id: true, name: true } });
    if (isDuplicateGroupName(d.name, others, current.id)) throw new ActionError(DUPLICATE_GROUP);
  }
  await db.crmCustomerGroup
    .update({
      where: { id: current.id },
      data: { ...(d.name !== undefined ? { name: d.name } : {}), ...(d.active !== undefined ? { active: d.active } : {}) },
    })
    .catch(rethrowDuplicate);
  revalidate(current.spaceId);
}

/**
 * Xoá chỉ khi chưa khách nào thuộc nhóm — đang có khách thì "Ngừng dùng" (giống Nguồn lead, spec mục 9). Khách thêm vào
 * nhóm đúng lúc xoá vẫn an toàn: khoá ngoại SET NULL đưa khách về "Chưa có nhóm".
 */
export async function deleteCustomerGroup(id: string): Promise<void> {
  const current = await loadManagedGroup(id);
  const customers = await db.crmCustomer.count({ where: { customerGroupId: current.id } });
  if (customers > 0) {
    throw new ActionError(`Nhóm đang có ${customers} khách — hãy chọn "Ngừng dùng" thay vì xoá, hoặc chuyển khách sang nhóm khác trước`);
  }
  await db.crmCustomerGroup.delete({ where: { id: current.id } });
  revalidate(current.spaceId);
}

/** Sắp xếp lại: `orderedIds` = toàn bộ nhóm của space theo thứ tự mới. */
export async function reorderCustomerGroups(spaceId: string, orderedIds: string[]): Promise<void> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "pipeline.manage");
  const ids = parseInput(z.array(z.string().min(1).max(40)).max(200), orderedIds);
  const owned = await db.crmCustomerGroup.count({ where: { spaceId: sid, id: { in: ids } } });
  if (owned !== ids.length || new Set(ids).size !== ids.length) throw new ActionError("Danh sách nhóm đã thay đổi — tải lại trang");
  await db.$transaction(ids.map((gid, order) => db.crmCustomerGroup.update({ where: { id: gid }, data: { order } })));
  revalidate(sid);
}
