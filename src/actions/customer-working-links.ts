"use server";

import { revalidatePath } from "next/cache";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess } from "@/lib/authz";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { loadWorkingLinkActor } from "@/lib/crm/customer-working-link-server";
import {
  WORKING_LINK_MSG,
  canAddWorkingLink,
  canDeleteWorkingLink,
  canEditWorkingLink,
  canSeeWorkingLink,
  isWorkingLinkStatus,
  parseWorkingLinkInput,
  type WorkingLinkDraft,
  type WorkingLinkStatus,
} from "@/lib/crm/customer-working-link-model";

// OGS-271 — thao tác ghi của tab "Working link" (màn Khách hàng). Mọi luật kiểm Ở MÁY CHỦ mỗi lượt (giao diện chỉ ẩn nút), theo
// customer-working-link-model.ts:
//  - Khách phải thuộc space đang mở + trong phạm vi xem theo vai (loadCustomerAccess — ngoài phạm vi / đã xoá = "không tồn tại").
//  - Dòng người gọi không xem được (Internal của người khác, mà người gọi không phải CEO / PIC) = như không tồn tại: sửa / đổi trạng thái /
//    xoá đều trả cùng câu "không tìm thấy", không lộ dòng có thật.

type Session = Awaited<ReturnType<typeof requireAuth>>;

/** Khách thuộc space đang mở + trong phạm vi xem. */
async function scopedCustomer(session: Session, spaceId: string, customerId: unknown) {
  const sid = await assertSpaceAccess(session, spaceId, "read");
  if (typeof customerId !== "string" || !isId(customerId)) throw new ActionError(CUSTOMER_NOT_FOUND);
  const access = await loadCustomerAccess(session, customerId);
  if (access.customer.spaceId !== sid) throw new ActionError(CUSTOMER_NOT_FOUND);
  return { sid, customer: access.customer };
}

/** Dòng + khách của dòng (đã kiểm phạm vi khách) + vai người gọi. Không xem được dòng → "không tìm thấy". */
async function visibleLink(session: Session, spaceId: string, linkId: unknown) {
  if (typeof linkId !== "string" || !isId(linkId)) throw new ActionError(WORKING_LINK_MSG.notFound);
  const link = await db.customerWorkingLink.findUnique({ where: { id: linkId }, select: { id: true, customerId: true, source: true, createdById: true } });
  if (!link) throw new ActionError(WORKING_LINK_MSG.notFound);
  const { sid, customer } = await scopedCustomer(session, spaceId, link.customerId);
  const actor = await loadWorkingLinkActor(session);
  if (!canSeeWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.notFound);
  return { sid, customer, link, actor };
}

const revalidate = (sid: string) => revalidatePath(`/spaces/${sid}/customers`);

/** Thêm 1 dòng: Status Active, ghi người thêm = người gọi, ngày thêm = lúc lưu. */
export async function createCustomerWorkingLink(spaceId: string, customerId: string, draft: WorkingLinkDraft): Promise<{ id: string }> {
  const session = await requireAuth();
  const { sid, customer } = await scopedCustomer(session, spaceId, customerId);
  const actor = await loadWorkingLinkActor(session);
  if (!canAddWorkingLink(actor)) throw new ActionError(WORKING_LINK_MSG.addDenied);
  const parsed = parseWorkingLinkInput(draft);
  if ("error" in parsed) throw new ActionError(parsed.error);
  const created = await db.customerWorkingLink.create({
    data: { customerId: customer.id, ...parsed.value, status: "ACTIVE", createdById: session.user.id },
    select: { id: true },
  });
  revalidate(sid);
  return { id: created.id };
}

/** Sửa Name, URL, Type, Source (Status đổi bằng nút riêng). Đổi sang Internal → người không còn quyền sẽ không thấy dòng nữa. */
export async function updateCustomerWorkingLink(spaceId: string, linkId: string, draft: WorkingLinkDraft): Promise<void> {
  const session = await requireAuth();
  const { sid, customer, link, actor } = await visibleLink(session, spaceId, linkId);
  if (!canEditWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.editDenied);
  const parsed = parseWorkingLinkInput(draft);
  if ("error" in parsed) throw new ActionError(parsed.error);
  await db.customerWorkingLink.update({ where: { id: link.id }, data: parsed.value });
  revalidate(sid);
}

/** Đổi Status Active ↔ Closed. */
export async function setCustomerWorkingLinkStatus(spaceId: string, linkId: string, status: WorkingLinkStatus): Promise<void> {
  const session = await requireAuth();
  if (!isWorkingLinkStatus(status)) throw new ActionError(WORKING_LINK_MSG.statusInvalid);
  const { sid, customer, link, actor } = await visibleLink(session, spaceId, linkId);
  if (!canEditWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.editDenied);
  await db.customerWorkingLink.update({ where: { id: link.id }, data: { status } });
  revalidate(sid);
}

/** Xoá hẳn 1 dòng (giao diện đã hỏi xác nhận). */
export async function deleteCustomerWorkingLink(spaceId: string, linkId: string): Promise<void> {
  const session = await requireAuth();
  const { sid, customer, link, actor } = await visibleLink(session, spaceId, linkId);
  if (!canDeleteWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.deleteDenied);
  await db.customerWorkingLink.delete({ where: { id: link.id } });
  revalidate(sid);
}
