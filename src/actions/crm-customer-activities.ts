"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { CustomerActivityType } from "@prisma/client";
import { db } from "@/lib/db";
import { changeLogWhere } from "@/lib/crm/customer-change-log-where";
import { assertSalesId, assertSpacePermission, requireSales, type SalesAccess } from "@/lib/sales/access";
import { securityLevelWhere, spaceDeniedMessage } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { vnDateFromYMD, vnDateOnly } from "@/lib/vn-time";
import { ActionError } from "@/lib/action-error";
import { customerCan, customerDeniedMessage } from "@/lib/crm/customer-permissions";

// Hoạt động chăm sóc khách (gọi, gặp, email, nhắn, ghé thăm, ghi chú) + việc cần làm tiếp, và lịch sử đổi
// thông tin khách — phục vụ trang khách hàng (khách hàng là trung tâm). Bình luận khách: src/actions/comments.ts.
// Quyền (docs/crm-sales/DESIGN.md — Quyền): xem = thành viên space CRM; GHI hoạt động / việc cần làm lên 1 khách = quyền
// sửa KHÁCH ĐÓ (khách mình phụ trách + "customer.edit_own", hoặc "customer.edit" — src/lib/crm/customer-permissions.ts);
// sửa / xoá hoạt động CỦA MÌNH = người tạo + "customer.edit_own" (có sẵn khi có "customer.edit"); người được giao việc
// tiếp theo luôn đánh dấu "đã làm" được; sửa hoạt động của người khác: không ai (chỉ người tạo, ADMIN); xoá của người
// khác = "customer.activity.delete".

const PAGE_SIZE = 30;
const ACTIVITY_TYPES = ["CALL", "MEETING", "EMAIL", "MESSAGE", "VISIT", "NOTE"] as const;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ");

export interface CustomerActivityItem {
  id: string;
  type: CustomerActivityType;
  title: string | null;
  note: string | null;
  /** ISO */
  occurredAt: string;
  dealId: string | null;
  /** "YYYY-MM-DD" */
  followUpAt: string | null;
  followUpNote: string | null;
  followUpBy: { id: string; name: string; avatarUrl?: string | null } | null;
  followUpDone: boolean;
  createdBy: { id: string; name: string; avatarUrl?: string | null };
  /** Người xem sửa được (người tạo có "customer.edit_own", hoặc ADMIN). Chỉ để ẩn nút — server kiểm lại. */
  canEdit: boolean;
  /** Người xem xoá được (của mình + "customer.edit_own", của người khác: "customer.activity.delete", ADMIN). */
  canDelete: boolean;
}

export interface CustomerChangeLogItem {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  user: { id: string; name: string; avatarUrl?: string | null };
  /** ISO */
  createdAt: string;
}

const activitySchema = z.object({
  type: z.enum(ACTIVITY_TYPES),
  title: z.string().trim().max(200).optional().nullable(),
  note: z.string().trim().max(5000).optional().nullable(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  dealId: z.string().min(1).max(40).optional().nullable(),
  followUpAt: ymd.optional().nullable(),
  followUpNote: z.string().trim().max(500).optional().nullable(),
  followUpById: z.string().min(1).max(40).optional().nullable(),
});

const createSchema = activitySchema.extend({ customerId: z.string().min(1).max(40) });
const updateSchema = activitySchema.partial().extend({ followUpDone: z.boolean().optional() });

const SELECT = {
  id: true,
  type: true,
  title: true,
  note: true,
  occurredAt: true,
  dealId: true,
  followUpAt: true,
  followUpNote: true,
  followUpDone: true,
  createdById: true,
  followUpBy: { select: { id: true, name: true, avatarUrl: true } },
  createdBy: { select: { id: true, name: true, avatarUrl: true } },
} as const;

type Row = {
  id: string;
  type: CustomerActivityType;
  title: string | null;
  note: string | null;
  occurredAt: Date;
  dealId: string | null;
  followUpAt: Date | null;
  followUpNote: string | null;
  followUpDone: boolean;
  createdById: string;
  followUpBy: { id: string; name: string; avatarUrl: string | null } | null;
  createdBy: { id: string; name: string; avatarUrl: string | null };
};

/** Người tạo + "customer.edit_own" (ADMIN luôn được) — sửa hoạt động; người được giao chỉ đánh dấu đã làm. */
function canEditActivity(access: SalesAccess, createdById: string): boolean {
  return access.isAdmin || (createdById === access.userId && access.hasSpace("customer.edit_own"));
}

/** Xoá: của người khác cần "customer.activity.delete"; của mình như sửa. */
function canDeleteActivity(access: SalesAccess, createdById: string): boolean {
  return canEditActivity(access, createdById) || access.hasSpace("customer.activity.delete");
}

function shape(row: Row, access: SalesAccess): CustomerActivityItem {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    note: row.note,
    occurredAt: row.occurredAt.toISOString(),
    dealId: row.dealId,
    followUpAt: row.followUpAt ? row.followUpAt.toISOString().slice(0, 10) : null,
    followUpNote: row.followUpNote,
    followUpBy: row.followUpBy,
    followUpDone: row.followUpDone,
    createdBy: row.createdBy,
    canEdit: canEditActivity(access, row.createdById),
    canDelete: canDeleteActivity(access, row.createdById),
  };
}

const CUSTOMER_NOT_FOUND = "Khách hàng không tồn tại hoặc đã bị xoá";
const ACTIVITY_NOT_FOUND = "Hoạt động không tồn tại hoặc đã bị xoá";

/**
 * Khách thuộc space nào → kiểm quyền thành viên space CRM. Không có khách và không phải thành viên space của khách cho
 * ra CÙNG 1 câu `notFound` (không lộ khách nào có thật).
 */
async function requireCustomer(
  customerId: unknown,
  notFound = CUSTOMER_NOT_FOUND,
): Promise<{ access: SalesAccess; customerId: string; ownerId: string | null }> {
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findUnique({ where: { id }, select: { spaceId: true, ownerId: true } });
  if (!customer) throw new ActionError(notFound);
  try {
    return { access: await requireSales(customer.spaceId), customerId: id, ownerId: customer.ownerId };
  } catch (err) {
    // requireSales (không truyền quyền) chỉ ném ActionError khi chưa đăng nhập / không phải thành viên / space không
    // phải CRM — cả 3 đều không được biết khách có tồn tại hay không.
    if (err instanceof ActionError) throw new ActionError(notFound);
    throw err;
  }
}

async function assertRefs(access: SalesAccess, data: { dealId?: string | null; followUpById?: string | null }) {
  if (data.dealId) {
    // Chỉ Deal của space này mà người dùng được xem (security level) — không gắn được deal bị ẩn.
    const deal = await db.workItem.findFirst({
      where: {
        AND: [
          { id: data.dealId, spaceId: access.spaceId, workItemType: { name: "Deal" } },
          securityLevelWhere(access.userId),
        ],
      },
      select: { id: true },
    });
    if (!deal) throw new ActionError("Deal không tồn tại trong space này hoặc bạn không có quyền xem");
  }
  if (data.followUpById) {
    const member = await db.spaceMember.findFirst({ where: { spaceId: access.spaceId, userId: data.followUpById }, select: { id: true } });
    if (!member) throw new ActionError("Người phụ trách việc tiếp theo phải là thành viên space");
  }
}

function revalidateCustomer(spaceId: string, customerId: string) {
  revalidatePath(`/spaces/${spaceId}/customers/${customerId}`);
  revalidatePath(`/spaces/${spaceId}/customers`);
}

/** Lọc việc tiếp theo ở tab Hoạt động: còn mở / quá hạn / đã xong. */
export type CustomerFollowUpFilter = "open" | "overdue" | "done";

const FOLLOW_UP_FILTERS: readonly CustomerFollowUpFilter[] = ["open", "overdue", "done"];

export async function getCustomerActivities(input: {
  customerId: string;
  page?: number;
  /** Lọc theo loại (CALL, MEETING…); bỏ trống = mọi loại. */
  type?: CustomerActivityType | null;
  followUp?: CustomerFollowUpFilter | null;
}): Promise<{ items: CustomerActivityItem[]; total: number }> {
  const { access, customerId } = await requireCustomer(input?.customerId);
  const page = Math.max(1, Math.floor(Number(input.page) || 1));
  const type = (ACTIVITY_TYPES as readonly string[]).includes(String(input.type)) ? (input.type as CustomerActivityType) : null;
  const followUp = FOLLOW_UP_FILTERS.includes(input.followUp as CustomerFollowUpFilter) ? (input.followUp as CustomerFollowUpFilter) : null;
  const where = {
    customerId,
    ...(type ? { type } : {}),
    ...(followUp === "open" ? { followUpDone: false, followUpAt: { not: null } } : {}),
    ...(followUp === "overdue" ? { followUpDone: false, followUpAt: { lt: vnDateOnly() } } : {}),
    ...(followUp === "done" ? { followUpDone: true, followUpAt: { not: null } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.customerActivity.findMany({
      where,
      select: SELECT,
      orderBy: { occurredAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.customerActivity.count({ where }),
  ]);
  return { items: rows.map((r) => shape(r, access)), total };
}

/** Việc cần làm còn mở của 1 khách (mọi người được giao), hạn sớm nhất trước — khối "Việc cần làm" trên dòng thời gian. */
export async function getCustomerFollowUps(input: { customerId: string }): Promise<CustomerActivityItem[]> {
  const { access, customerId } = await requireCustomer(input?.customerId);
  const rows = await db.customerActivity.findMany({
    where: { customerId, followUpDone: false, followUpAt: { not: null } },
    select: SELECT,
    orderBy: [{ followUpAt: "asc" }, { occurredAt: "desc" }],
    take: 50,
  });
  return rows.map((r) => shape(r, access));
}

/**
 * Ghi hoạt động / việc cần làm: quyền sửa KHÁCH ĐÓ — khách mình phụ trách ("customer.edit_own") hoặc "customer.edit"
 * (Người xem không ghi được; Thành viên không ghi lên khách của người khác).
 */
export async function createCustomerActivity(input: unknown): Promise<CustomerActivityItem> {
  const data = parseInput(createSchema, input);
  const { access, customerId, ownerId } = await requireCustomer(data.customerId);
  if (!customerCan(access.hasSpace, access.userId, ownerId).edit) throw new ActionError(customerDeniedMessage(access.hasSpace, "edit"));
  await assertRefs(access, data);
  if (!data.title && !data.note) throw new ActionError("Nhập tiêu đề hoặc nội dung hoạt động");
  const row = await db.customerActivity.create({
    data: {
      spaceId: access.spaceId,
      customerId,
      type: data.type,
      title: data.title || null,
      note: data.note || null,
      occurredAt: data.occurredAt ? new Date(data.occurredAt) : new Date(),
      dealId: data.dealId ?? null,
      followUpAt: data.followUpAt ? vnDateFromYMD(data.followUpAt) : null,
      followUpNote: data.followUpNote || null,
      followUpById: data.followUpById ?? (data.followUpAt ? access.userId : null),
      createdById: access.userId,
    },
    select: SELECT,
  });
  revalidateCustomer(access.spaceId, customerId);
  return shape(row, access);
}

/** Không có hoạt động và không phải thành viên space của khách → cùng 1 câu ACTIVITY_NOT_FOUND. */
async function loadForWrite(id: unknown) {
  const activityId = assertSalesId(id);
  const row = await db.customerActivity.findUnique({ where: { id: activityId }, select: { customerId: true, createdById: true, followUpById: true } });
  if (!row) throw new ActionError(ACTIVITY_NOT_FOUND);
  const { access } = await requireCustomer(row.customerId, ACTIVITY_NOT_FOUND);
  return { activityId, row, access };
}

/**
 * Sửa: người tạo có "customer.edit_own" (hoặc ADMIN) — hoạt động của người khác không ai sửa được. Đánh dấu "đã làm"
 * việc tiếp theo (chỉ gửi `followUpDone`): thêm người được giao (kể cả khi không có quyền sửa khách).
 */
export async function updateCustomerActivity(id: string, input: unknown): Promise<CustomerActivityItem> {
  const { activityId, row, access } = await loadForWrite(id);
  const data = parseInput(updateSchema, input);
  const onlyDone = Object.keys(data).every((k) => k === "followUpDone");
  const assigneeTick = onlyDone && row.followUpById === access.userId;
  if (!assigneeTick && !access.isAdmin) {
    if (row.createdById !== access.userId) {
      throw new ActionError("Chỉ người tạo mới sửa được hoạt động này (người được giao chỉ đánh dấu đã làm)");
    }
    assertSpacePermission(access, "customer.edit_own");
  }
  await assertRefs(access, data);
  const updated = await db.customerActivity.update({
    where: { id: activityId },
    data: {
      ...(data.type ? { type: data.type } : {}),
      ...(data.title !== undefined ? { title: data.title || null } : {}),
      ...(data.note !== undefined ? { note: data.note || null } : {}),
      ...(data.occurredAt ? { occurredAt: new Date(data.occurredAt) } : {}),
      ...(data.dealId !== undefined ? { dealId: data.dealId ?? null } : {}),
      ...(data.followUpAt !== undefined ? { followUpAt: data.followUpAt ? vnDateFromYMD(data.followUpAt) : null } : {}),
      ...(data.followUpNote !== undefined ? { followUpNote: data.followUpNote || null } : {}),
      ...(data.followUpById !== undefined ? { followUpById: data.followUpById ?? null } : {}),
      ...(data.followUpDone !== undefined ? { followUpDone: data.followUpDone } : {}),
    },
    select: SELECT,
  });
  revalidateCustomer(access.spaceId, row.customerId);
  return shape(updated, access);
}

/** Xoá: của mình cần "customer.edit_own"; của người khác cần "customer.activity.delete" (ADMIN luôn được). */
export async function deleteCustomerActivity(id: string): Promise<{ id: string }> {
  const { activityId, row, access } = await loadForWrite(id);
  if (!canDeleteActivity(access, row.createdById)) {
    throw new ActionError(spaceDeniedMessage(row.createdById === access.userId ? "customer.edit_own" : "customer.activity.delete"));
  }
  await db.customerActivity.delete({ where: { id: activityId } });
  revalidateCustomer(access.spaceId, row.customerId);
  return { id: activityId };
}

/** Lịch sử đổi thông tin khách (mới nhất trước). */
export async function getCustomerChangeLogs(input: { customerId: string; page?: number }): Promise<{ items: CustomerChangeLogItem[]; total: number }> {
  const { customerId, access } = await requireCustomer(input?.customerId);
  const page = Math.max(1, Math.floor(Number(input.page) || 1));
  // OGS-59: không có quyền "Xem thông tin hoá đơn khách" → không thấy dòng đổi MST / tên xuất hoá đơn / địa chỉ thanh toán.
  const where = changeLogWhere(customerId, access.hasSpace("customer.billing.view"));
  const [rows, total] = await Promise.all([
    db.customerChangeLog.findMany({
      where,
      select: { id: true, field: true, oldValue: true, newValue: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.customerChangeLog.count({ where }),
  ]);
  return { items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })), total };
}

/** Việc chăm sóc khách cần làm của tôi (đến hạn / quá hạn, chưa xong) trong space. */
export async function getMyCustomerFollowUps(spaceId: string): Promise<(CustomerActivityItem & { customer: { id: string; name: string } })[]> {
  const access = await requireSales(spaceId);
  const rows = await db.customerActivity.findMany({
    where: { spaceId: access.spaceId, followUpById: access.userId, followUpDone: false, followUpAt: { not: null } },
    select: { ...SELECT, customer: { select: { id: true, name: true } } },
    orderBy: { followUpAt: "asc" },
    take: 50,
  });
  return rows.map((r) => ({ ...shape(r, access), customer: r.customer }));
}
