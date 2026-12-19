"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertCustomerCan, CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { parseInput } from "@/lib/validations/goal";
import { contactInputSchema, sortContacts, type ContactChannel, type ContactInput, type ContactRole } from "@/lib/crm/customer-info-model";

// Hồ sơ khách — tab "Thông tin & Đầu mối" (OGS-59).
//  - getCustomerInfo: trường hồ sơ mới (pháp nhân, thương hiệu, website, đối tác, lý do chưa xác định đầu mối, người tạo, ngày
//    tạo / sửa) + 3 trường hoá đơn CHỈ khi có "customer.billing.view" (không có → null, cờ canViewBilling = false).
//    Sửa các trường này: updateCustomer (src/actions/crm.ts) — cùng luật quyền + luật chuyển Active.
//  - Đầu mối (nhiều người liên hệ): đọc = thành viên space CRM; thêm / sửa / xoá = quyền sửa khách đó (customer.edit /
//    customer.edit_own khi mình phụ trách). Mỗi khách tối đa 1 đầu mối chính: đặt chính → chính cũ tự bỏ (cùng transaction;
//    index riêng phần crm_customer_contact_primary_uq chặn nốt 2 lượt cùng lúc). Đổi đầu mối chính ghi Lịch sử thay đổi.
//    Xoá / đổi đầu mối chính của khách đang Active: không chặn — chỉ kiểm lại ở lần chuyển sang Active tiếp theo (spec mục 9).

export interface CustomerContactItem {
  id: string;
  fullName: string;
  title: string | null;
  company: string | null;
  role: ContactRole | null;
  email: string | null;
  phone: string | null;
  channel: ContactChannel | null;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerInfo {
  legalEntity: string | null;
  brand: string | null;
  website: string | null;
  partner: { id: string; name: string } | null;
  contactUnknownReason: string | null;
  /** null = người xem không có quyền "Xem thông tin hoá đơn khách" (server không trả giá trị). */
  billing: { taxCode: string | null; invoiceName: string | null; billingAddress: string | null } | null;
  canViewBilling: boolean;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

const CONTACT_SELECT = {
  id: true,
  fullName: true,
  title: true,
  company: true,
  role: true,
  email: true,
  phone: true,
  channel: true,
  isPrimary: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CrmCustomerContactSelect;

type ContactRow = Prisma.CrmCustomerContactGetPayload<{ select: typeof CONTACT_SELECT }>;

const shapeContact = (c: ContactRow): CustomerContactItem => ({ ...c, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() });

const CONTACT_NOT_FOUND = "Đầu mối không tồn tại hoặc đã bị xoá";
const PRIMARY_FIELD = "primaryContact";

async function requireCustomerInSpace(spaceId: string, customerId: string) {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const found = await db.crmCustomer.findFirst({ where: { AND: [{ id, spaceId: access.spaceId }, access.customerWhere] }, select: { id: true } });
  if (!found) throw new ActionError(CUSTOMER_NOT_FOUND);
  return { access, customerId: id };
}

/** Thông tin hồ sơ (OGS-59) cho phần Thông tin của tab. 3 trường hoá đơn chỉ có khi người xem có quyền. */
export async function getCustomerInfo(spaceId: string, customerId: string): Promise<CustomerInfo> {
  const { access, customerId: id } = await requireCustomerInSpace(spaceId, customerId);
  const canViewBilling = access.hasSpace("customer.billing.view");
  const c = await db.crmCustomer.findUniqueOrThrow({
    where: { id },
    select: {
      legalEntity: true,
      brand: true,
      website: true,
      partner: { select: { id: true, name: true } },
      contactUnknownReason: true,
      // Không có quyền → không đọc 3 cột (không lọt ra dữ liệu trang).
      ...(canViewBilling ? { taxCode: true, invoiceName: true, billingAddress: true } : {}),
      createdBy: { select: { id: true, name: true } },
      createdAt: true,
      updatedAt: true,
    },
  });
  const row = c as typeof c & { taxCode?: string | null; invoiceName?: string | null; billingAddress?: string | null };
  return {
    legalEntity: row.legalEntity,
    brand: row.brand,
    website: row.website,
    partner: row.partner,
    contactUnknownReason: row.contactUnknownReason,
    billing: canViewBilling ? { taxCode: row.taxCode ?? null, invoiceName: row.invoiceName ?? null, billingAddress: row.billingAddress ?? null } : null,
    canViewBilling,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Đầu mối của khách: chính trước, còn hiệu lực trước, rồi theo ngày tạo. */
export async function getCustomerContacts(spaceId: string, customerId: string): Promise<CustomerContactItem[]> {
  const { customerId: id } = await requireCustomerInSpace(spaceId, customerId);
  return listContacts(id);
}

async function listContacts(customerId: string, client: Prisma.TransactionClient = db): Promise<CustomerContactItem[]> {
  const rows = await client.crmCustomerContact.findMany({ where: { customerId }, select: CONTACT_SELECT, orderBy: { createdAt: "asc" }, take: 500 });
  return sortContacts(rows.map(shapeContact));
}

const primaryName = async (tx: Prisma.TransactionClient, customerId: string): Promise<string | null> =>
  (await tx.crmCustomerContact.findFirst({ where: { customerId, isPrimary: true }, select: { fullName: true } }))?.fullName ?? null;

/** Ghi Lịch sử thay đổi khi đầu mối chính đổi (tên trước → sau). */
async function logPrimaryChange(tx: Prisma.TransactionClient, customerId: string, userId: string, before: string | null): Promise<void> {
  const after = await primaryName(tx, customerId);
  if (before === after) return;
  await tx.customerChangeLog.create({
    data: { customerId, field: PRIMARY_FIELD, oldValue: before?.slice(0, 1000) ?? null, newValue: after?.slice(0, 1000) ?? null, userId },
  });
}

/** Lỗi trùng index đầu mối chính (2 người đặt chính cùng lúc). */
function rethrowPrimaryConflict(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw new ActionError("Đầu mối chính vừa được người khác đổi — tải lại trang rồi thử lại");
  }
  throw err;
}

async function loadEditableCustomer(customerId: unknown) {
  const session = await requireAuth();
  const access = await loadCustomerAccess(session, customerId);
  assertCustomerCan(access, "edit");
  return { userId: session.user.id, customer: access.customer };
}

async function loadEditableContact(contactId: unknown) {
  const id = assertSalesId(contactId, "contactId");
  const contact = await db.crmCustomerContact.findUnique({ where: { id }, select: { id: true, customerId: true } });
  if (!contact) throw new ActionError(CONTACT_NOT_FOUND);
  // Người ngoài space nhận cùng câu "không tồn tại" (loadCustomerAccess).
  const { userId, customer } = await loadEditableCustomer(contact.customerId).catch((err: unknown) => {
    if (err instanceof ActionError && err.message === CUSTOMER_NOT_FOUND) throw new ActionError(CONTACT_NOT_FOUND);
    throw err;
  });
  return { contactId: contact.id, userId, customer };
}

function revalidateCustomer(spaceId: string, customerId: string) {
  revalidatePath(`/spaces/${spaceId}/customers/${customerId}`);
}

/** Thêm đầu mối. Đặt làm chính → đầu mối chính cũ tự bỏ chính. Trả danh sách mới. */
export async function createCustomerContact(customerId: string, data: ContactInput): Promise<CustomerContactItem[]> {
  const { userId, customer } = await loadEditableCustomer(customerId);
  const d = parseInput(contactInputSchema, data);
  const list = await db
    .$transaction(async (tx) => {
      const before = await primaryName(tx, customer.id);
      if (d.isPrimary) await tx.crmCustomerContact.updateMany({ where: { customerId: customer.id, isPrimary: true }, data: { isPrimary: false } });
      await tx.crmCustomerContact.create({ data: { ...d, customerId: customer.id } });
      await logPrimaryChange(tx, customer.id, userId, before);
      return listContacts(customer.id, tx);
    })
    .catch(rethrowPrimaryConflict);
  revalidateCustomer(customer.spaceId, customer.id);
  return list;
}

/** Sửa đầu mối (gửi đủ form). Đặt làm chính → đầu mối chính cũ tự bỏ chính. */
export async function updateCustomerContact(contactId: string, data: ContactInput): Promise<CustomerContactItem[]> {
  const { contactId: id, userId, customer } = await loadEditableContact(contactId);
  const d = parseInput(contactInputSchema, data);
  const list = await db
    .$transaction(async (tx) => {
      const before = await primaryName(tx, customer.id);
      if (d.isPrimary) {
        await tx.crmCustomerContact.updateMany({ where: { customerId: customer.id, isPrimary: true, id: { not: id } }, data: { isPrimary: false } });
      }
      await tx.crmCustomerContact.update({ where: { id }, data: d });
      await logPrimaryChange(tx, customer.id, userId, before);
      return listContacts(customer.id, tx);
    })
    .catch((err: unknown) => {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") throw new ActionError(CONTACT_NOT_FOUND);
      return rethrowPrimaryConflict(err);
    });
  revalidateCustomer(customer.spaceId, customer.id);
  return list;
}

/** Xoá đầu mối (giao diện hỏi xác nhận trước). Xoá đầu mối chính không chặn — kể cả khách đang Active (spec mục 9). */
export async function deleteCustomerContact(contactId: string): Promise<CustomerContactItem[]> {
  const { contactId: id, userId, customer } = await loadEditableContact(contactId);
  const list = await db.$transaction(async (tx) => {
    const before = await primaryName(tx, customer.id);
    await tx.crmCustomerContact.deleteMany({ where: { id } });
    await logPrimaryChange(tx, customer.id, userId, before);
    return listContacts(customer.id, tx);
  });
  revalidateCustomer(customer.spaceId, customer.id);
  return list;
}
