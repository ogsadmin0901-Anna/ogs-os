"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess, canAccessSpace } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { requireSales } from "@/lib/sales/access";
import { isDuplicateCatalogName } from "@/lib/crm/customer-catalog-model";

// Danh mục Đối tác giới thiệu khách của space CRM (OGS-59) — Cài đặt CRM → Đối tác. Chỉ tên + quan hệ, KHÔNG có tài khoản
// đăng nhập. Đọc = thành viên space CRM (ô "Đối tác giới thiệu" ở hồ sơ khách); thêm / sửa / xoá = quản trị space CRM
// ("pipeline.manage", như Nguồn lead / Ngành). Đối tác đang được khách dùng thì không xoá được (báo số khách).

export interface CrmPartnerRow {
  id: string;
  name: string;
  relation: string | null;
  /** Số khách đang chọn đối tác này. */
  customers: number;
}

const NOT_FOUND = "Đối tác không tồn tại hoặc bạn không có quyền";
const DUPLICATE = "Đã có đối tác cùng tên trong space này — đặt tên khác";

const partnerName = z.string({ error: "Tên đối tác không hợp lệ" }).trim().min(1, "Nhập tên đối tác").max(200, "Tên đối tác tối đa 200 ký tự");
const partnerRelation = z
  .string({ error: "Quan hệ không hợp lệ" })
  .trim()
  .max(200, "Quan hệ tối đa 200 ký tự")
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ? v : null));
const createSchema = z.object({ spaceId: z.string().min(1).max(40), name: partnerName, relation: partnerRelation });
const updateSchema = z.object({ name: partnerName.optional(), relation: partnerRelation });

async function loadManagedPartner(id: unknown): Promise<{ id: string; spaceId: string }> {
  const session = await requireAuth();
  if (typeof id !== "string" || id.length === 0 || id.length > 40) throw new ActionError(NOT_FOUND);
  const partner = await db.crmPartner.findUnique({ where: { id }, select: { id: true, spaceId: true } });
  if (!partner || !(await canAccessSpace(session, partner.spaceId, "read"))) throw new ActionError(NOT_FOUND);
  await assertSpaceAccess(session, partner.spaceId, "pipeline.manage");
  return partner;
}

function revalidate(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Đối tác của space (theo tên) kèm số khách đang dùng — thành viên space CRM xem được. */
export async function listCrmPartners(spaceId: string): Promise<CrmPartnerRow[]> {
  const access = await requireSales(spaceId);
  const rows = await db.crmPartner.findMany({
    where: { spaceId: access.spaceId },
    select: { id: true, name: true, relation: true, _count: { select: { customers: true } } },
    orderBy: [{ name: "asc" }, { createdAt: "asc" }],
    take: 1000,
  });
  return rows.map(({ _count, ...r }) => ({ ...r, customers: _count.customers }));
}

/** Thêm đối tác; tên trùng trong space (không phân biệt hoa thường) bị chặn. */
export async function createCrmPartner(data: { spaceId: string; name: string; relation?: string | null }): Promise<{ id: string }> {
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, data?.spaceId, "pipeline.manage");
  await requireSales(spaceId);
  const d = parseInput(createSchema, data);
  const existing = await db.crmPartner.findMany({ where: { spaceId }, select: { id: true, name: true } });
  if (isDuplicateCatalogName(d.name, existing)) throw new ActionError(DUPLICATE);
  const partner = await db.crmPartner.create({ data: { spaceId, name: d.name, relation: d.relation ?? null }, select: { id: true } });
  revalidate(spaceId);
  return partner;
}

/** Sửa tên / quan hệ. Khách đang dùng đối tác thấy tên mới (lịch sử thay đổi giữ tên lúc đổi). */
export async function updateCrmPartner(id: string, data: { name?: string; relation?: string | null }): Promise<void> {
  const current = await loadManagedPartner(id);
  const d = parseInput(updateSchema, data);
  if (d.name !== undefined) {
    const others = await db.crmPartner.findMany({ where: { spaceId: current.spaceId }, select: { id: true, name: true } });
    if (isDuplicateCatalogName(d.name, others, current.id)) throw new ActionError(DUPLICATE);
  }
  await db.crmPartner.update({
    where: { id: current.id },
    data: { ...(d.name !== undefined ? { name: d.name } : {}), ...(d.relation !== undefined ? { relation: d.relation } : {}) },
  });
  revalidate(current.spaceId);
}

/** Xoá chỉ khi chưa khách nào dùng — còn khách dùng thì chặn, báo số khách (khoá ngoại cũng chặn nếu khách gắn đúng lúc xoá). */
export async function deleteCrmPartner(id: string): Promise<void> {
  const current = await loadManagedPartner(id);
  const blocked = (n: number) => new ActionError(`Đối tác đang được ${n} khách dùng — đổi đối tác giới thiệu của các khách đó trước khi xoá`);
  const customers = await db.crmCustomer.count({ where: { partnerId: current.id } });
  if (customers > 0) throw blocked(customers);
  try {
    await db.crmPartner.delete({ where: { id: current.id } });
  } catch (err) {
    if ((err as { code?: unknown }).code === "P2003") throw blocked(await db.crmCustomer.count({ where: { partnerId: current.id } }));
    throw err;
  }
  revalidate(current.spaceId);
}
