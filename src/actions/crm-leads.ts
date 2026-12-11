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
import type { LeadPhase } from "@/lib/crm/lead-phase";
import { ensureCustomerCatalogs } from "@/lib/crm/customer-catalogs-db";

// Khai thác lead (docs/specs/CRM-lead-dashboard.md): danh mục Nguồn lead của space CRM + danh mục chọn cho
// form khách / deal / bộ lọc dashboard. Sản phẩm = Product line (Product, dùng chung toàn hệ thống).
// Đọc: thành viên space CRM. Thêm / sửa / sắp xếp / xoá nguồn lead: "pipeline.manage" (như giai đoạn pipeline — mặc định
// Owner / Quản lý). Số deal theo nguồn chỉ đếm deal người xem thấy (security level).

export interface LeadSourceOption {
  id: string;
  name: string;
  color: string;
  active: boolean;
}

export interface LeadProductOption {
  id: string;
  name: string;
}

export interface LeadOptions {
  sources: LeadSourceOption[];
  /** Product line chọn cho deal (WorkItem.productId) + bộ lọc Sản phẩm của dashboard lead. */
  products: LeadProductOption[];
  stages: { id: string; name: string; color: string; phase: LeadPhase }[];
  /** Nhóm khách hàng (EXC-2176) — cả nhóm ngừng dùng (ô chọn chỉ hiện nhóm đang dùng + nhóm khách đang ở). */
  customerGroups: { id: string; name: string; active: boolean }[];
  /** OGS-57: Ngành + Trạng thái hồ sơ — cả mục đã ẩn (ô chọn chỉ hiện mục đang dùng + mục khách đang giữ). */
  industries: { id: string; name: string; active: boolean }[];
  /** OGS-124: kèm màu chip (null = chưa chọn → slate). */
  profileStatuses: { id: string; name: string; active: boolean; color: string | null }[];
}

const EMPTY_OPTIONS: LeadOptions = { sources: [], products: [], stages: [], customerGroups: [], industries: [], profileStatuses: [] };
const PRODUCT_OPTIONS_MAX = 2000;

/** Danh mục chọn — thành viên space CRM; space khác / không phải thành viên → rỗng. */
export async function getLeadOptions(spaceId: string): Promise<LeadOptions> {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId, "read"))) return EMPTY_OPTIONS;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  if (space?.type !== "CRM") return EMPTY_OPTIONS;
  await ensureCustomerCatalogs(spaceId);
  const catalogArgs = { where: { spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" as const }, { name: "asc" as const }] };
  const [sources, products, stages, customerGroups, industries, profileStatuses] = await Promise.all([
    db.crmLeadSource.findMany({
      where: { spaceId },
      select: { id: true, name: true, color: true, active: true },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    }),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: PRODUCT_OPTIONS_MAX }),
    db.crmPipelineStage.findMany({
      where: { spaceId },
      select: { id: true, name: true, color: true, phase: true },
      orderBy: { order: "asc" },
    }),
    db.crmCustomerGroup.findMany({ where: { spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.crmIndustry.findMany(catalogArgs),
    db.crmProfileStatus.findMany({ ...catalogArgs, select: { ...catalogArgs.select, color: true } }),
  ]);
  return { sources, products, stages, customerGroups, industries, profileStatuses };
}

// ========== Nguồn lead (Settings) ==========

const sourceName = z.string({ error: "Tên nguồn không hợp lệ" }).trim().min(1, "Tên nguồn không được để trống").max(100, "Tên nguồn tối đa 100 ký tự");
const sourceColor = z.string({ error: "Màu không hợp lệ" }).trim().regex(/^#[0-9a-fA-F]{3,8}$/, "Màu không hợp lệ");
const createSourceSchema = z.object({ name: sourceName, color: sourceColor.optional() });
const updateSourceSchema = z.object({ name: sourceName.optional(), color: sourceColor.optional(), active: z.boolean().optional() });

const DUPLICATE_SOURCE = "Đã có nguồn lead cùng tên trong space này";
const SOURCE_NOT_FOUND = "Nguồn lead không tồn tại hoặc bạn không có quyền";

function rethrowDuplicate(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(DUPLICATE_SOURCE);
  throw err;
}

async function loadManagedSource(id: unknown): Promise<{ id: string; spaceId: string }> {
  const session = await requireAuth();
  if (typeof id !== "string" || id.length === 0 || id.length > 40) throw new ActionError(SOURCE_NOT_FOUND);
  const source = await db.crmLeadSource.findUnique({ where: { id }, select: { id: true, spaceId: true } });
  if (!source || !(await canAccessSpace(session, source.spaceId, "read"))) throw new ActionError(SOURCE_NOT_FOUND);
  await assertSpaceAccess(session, source.spaceId, "pipeline.manage");
  return source;
}

/** Danh sách nguồn kèm số khách / deal đang dùng (trang Settings). */
export async function listLeadSources(spaceId: string) {
  const access = await requireSales(spaceId);
  const rows = await db.crmLeadSource.findMany({
    where: { spaceId: access.spaceId },
    select: {
      id: true,
      name: true,
      color: true,
      active: true,
      order: true,
      _count: { select: { customers: true, deals: { where: securityLevelWhere(access.userId) } } },
    },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });
  return rows.map(({ _count, ...r }) => ({ ...r, customers: _count.customers, deals: _count.deals }));
}

export async function createLeadSource(data: { spaceId: string; name: string; color?: string }) {
  const session = await requireAuth();
  const spaceId = await assertSpaceAccess(session, data?.spaceId, "pipeline.manage");
  await requireSales(spaceId);
  const d = parseInput(createSourceSchema, data);
  const max = await db.crmLeadSource.aggregate({ where: { spaceId }, _max: { order: true } });
  const source = await db.crmLeadSource
    .create({ data: { spaceId, name: d.name, ...(d.color ? { color: d.color } : {}), order: (max._max.order ?? -1) + 1 } })
    .catch(rethrowDuplicate);
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return source;
}

export async function updateLeadSource(id: string, data: { name?: string; color?: string; active?: boolean }) {
  const current = await loadManagedSource(id);
  const d = parseInput(updateSourceSchema, data);
  const source = await db.crmLeadSource.update({ where: { id: current.id }, data: d }).catch(rethrowDuplicate);
  revalidatePath(`/spaces/${current.spaceId}`, "layout");
  return source;
}

/** Xoá chỉ khi chưa khách / deal nào dùng — đang dùng thì "Ngừng dùng" (spec 7.1). */
export async function deleteLeadSource(id: string) {
  const current = await loadManagedSource(id);
  const [customers, deals] = await Promise.all([
    db.crmCustomer.count({ where: { leadSourceId: current.id } }),
    db.workItem.count({ where: { leadSourceId: current.id } }),
  ]);
  if (customers + deals > 0) {
    throw new ActionError(`Nguồn đang được dùng (${customers} khách, ${deals} deal) — hãy chọn "Ngừng dùng" thay vì xoá`);
  }
  await db.crmLeadSource.delete({ where: { id: current.id } });
  revalidatePath(`/spaces/${current.spaceId}`, "layout");
}

export async function reorderLeadSources(spaceId: string, orderedIds: string[]) {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "pipeline.manage");
  const ids = parseInput(z.array(z.string().min(1).max(40)).max(200), orderedIds);
  const owned = await db.crmLeadSource.count({ where: { spaceId: sid, id: { in: ids } } });
  if (owned !== ids.length) throw new ActionError(SOURCE_NOT_FOUND);
  await db.$transaction(ids.map((id, order) => db.crmLeadSource.update({ where: { id }, data: { order } })));
  revalidatePath(`/spaces/${sid}`, "layout");
}
