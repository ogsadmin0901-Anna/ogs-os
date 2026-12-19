"use server";

// Insight KH (EXC-2291): tạo từ nút Gửi phản hồi góc phải (mọi trang), xem ở thẻ "Insight KH" của trang khách. Insight thuộc space CRM
// của khách (không theo trang đang đứng) và không vào bảng Discovery.
// Quyền (spec mục 8): xem / tìm / tạo = thành viên space CRM của khách (hoặc ADMIN) — cùng luật requireSales mà trang
// khách đang dùng. Luật kiểm dữ liệu + câu chữ: src/lib/crm/customer-insight-model.ts.

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { getEffectivePermissions } from "@/lib/rbac/can";
import { requireSales } from "@/lib/sales/access";
import {
  INSIGHT_CUSTOMER_GONE,
  INSIGHT_DENIED,
  INSIGHT_NO_CRM,
  normalizeInsightDraft,
  showInsightSpaceName,
} from "@/lib/crm/customer-insight-model";

const SEARCH_LIMIT = 20;

export interface InsightCustomerOption {
  id: string;
  name: string;
  phone: string | null;
  company: string | null;
  /** Tên space CRM — chỉ có khi người dùng xem được từ 2 space CRM trở lên (spec mục 7). */
  spaceName: string | null;
}

export interface CustomerInsightItem {
  id: string;
  title: string;
  description: string | null;
  createdByName: string;
  createdAt: string;
}

/** Space CRM người gọi xem được khách: thành viên; ADMIN (enum hoặc role RBAC isAdmin — như requireSales) thấy mọi space CRM. */
async function viewableCrmSpaces(): Promise<{ id: string; name: string }[]> {
  const session = await requireAuth();
  const userId = session.user.id;
  const isAdmin = session.user.role === "ADMIN" || (await getEffectivePermissions(userId)) === "ALL";
  return db.space.findMany({
    where: { type: "CRM", ...(isAdmin ? {} : { members: { some: { userId } } }) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

/** Có hiện loại "Insight KH" trong form Gửi phản hồi không — người không xem được khách ở space CRM nào thì ẩn. */
export async function getCustomerInsightAccess(): Promise<{ canUse: boolean }> {
  const spaces = await viewableCrmSpaces();
  return { canUse: spaces.length > 0 };
}

/** Ô chọn khách của form Insight KH: chỉ khách thuộc các space CRM người gọi xem được; tìm theo tên / SĐT / công ty. */
export async function searchInsightCustomers(input: { query?: string }): Promise<InsightCustomerOption[]> {
  const spaces = await viewableCrmSpaces();
  if (spaces.length === 0) throw new ActionError(INSIGHT_NO_CRM);
  const q = typeof input?.query === "string" ? input.query.trim().slice(0, 100) : "";
  const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
  const withSpace = showInsightSpaceName(spaces.length);
  const session = await requireAuth();
  const rows = await db.crmCustomer.findMany({
    where: {
      AND: [
        { spaceId: { in: spaces.map((s) => s.id) } },
        // OGS-174: chỉ khách người gọi mở được hồ sơ.
        customerViewWhere(session.user.workScope),
        q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { phone: { contains: q } },
                { company: { contains: q, mode: "insensitive" } },
              ],
            }
          : {},
      ],
    },
    select: { id: true, name: true, phone: true, company: true, spaceId: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: SEARCH_LIMIT,
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    company: c.company,
    spaceName: withSpace ? spaceName.get(c.spaceId) ?? null : null,
  }));
}

/** Nạp khách + kiểm người gọi là thành viên space CRM của khách. Không có khách → INSIGHT_CUSTOMER_GONE. */
async function loadCustomerForInsight(customerId: string) {
  const customer = await db.crmCustomer.findUnique({
    where: { id: customerId },
    select: { id: true, name: true, spaceId: true },
  });
  if (!customer) throw new ActionError(INSIGHT_CUSTOMER_GONE);
  try {
    const access = await requireSales(customer.spaceId);
    // OGS-174: khách ngoài phạm vi xem theo vai trò → như không phải thành viên.
    if (!(await db.crmCustomer.count({ where: { AND: [{ id: customer.id }, access.customerWhere] } }))) throw new ActionError(INSIGHT_DENIED);
    return { customer, access };
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(INSIGHT_DENIED);
    throw err;
  }
}

/** Lưu insight cho 1 khách. spaceId lấy từ khách (spec mục 6). Không tạo gì trên bảng Discovery. */
export async function createCustomerInsight(input: {
  customerId: string;
  title: string;
  description?: string | null;
}): Promise<{ id: string; customerId: string; customerName: string }> {
  await requireAuth();
  const draft = normalizeInsightDraft(input);
  if (!draft.ok) throw new ActionError(draft.error);
  const { customer, access } = await loadCustomerForInsight(draft.value.customerId);
  try {
    const row = await db.customerInsight.create({
      data: {
        customerId: customer.id,
        spaceId: customer.spaceId,
        title: draft.value.title,
        description: draft.value.description,
        createdById: access.userId,
      },
      select: { id: true },
    });
    return { id: row.id, customerId: customer.id, customerName: customer.name };
  } catch (err) {
    // Khách vừa bị xoá giữa lúc kiểm và lúc lưu (khoá ngoại hỏng) → báo rõ, không lưu.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(INSIGHT_CUSTOMER_GONE);
    throw err;
  }
}

/** Mọi insight của 1 khách, mới nhất lên đầu — thẻ "Insight KH" ở trang chi tiết khách. Ai xem được khách thì xem được. */
export async function listCustomerInsights(customerId: string): Promise<CustomerInsightItem[]> {
  await requireAuth();
  if (typeof customerId !== "string" || !customerId || customerId.length > 40) throw new ActionError("Khách hàng không hợp lệ");
  const { customer } = await loadCustomerForInsight(customerId);
  const rows = await db.customerInsight.findMany({
    where: { customerId: customer.id, spaceId: customer.spaceId },
    select: { id: true, title: true, description: true, createdAt: true, createdBy: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    createdByName: r.createdBy.name,
    createdAt: r.createdAt.toISOString(),
  }));
}
