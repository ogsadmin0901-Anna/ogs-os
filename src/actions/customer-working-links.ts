"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess } from "@/lib/authz";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { loadWorkingLinkActor, loadWorkingLinkColumns, loadWorkingLinkStudio, readValues } from "@/lib/crm/customer-working-link-server";
import { loadClientRows, loadClientsViewer } from "@/lib/crm/clients-screen-server";
import { SPACE_FORBIDDEN } from "@/lib/space-decision";
import {
  clampStudioTake,
  parseStudioCursor,
  parseStudioQuery,
  type WorkingLinkStudioPage,
} from "@/lib/crm/customer-working-link-studio-model";
import { columnByKey, optionByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import {
  WORKING_LINK_MSG,
  canAddWorkingLink,
  canDeleteWorkingLink,
  canEditWorkingLink,
  canSeeWorkingLink,
  hasDuplicateWorkingLinkUrl,
  isStatusKey,
  normalizeWorkingLinkUrl,
  parseWorkingLinkInput,
  type WorkingLinkDraft,
  type WorkingLinkInput,
} from "@/lib/crm/customer-working-link-model";

// OGS-271 — thao tác ghi DÒNG của tab "Working link" (màn Khách hàng). Cột: customer-working-link-columns.ts. Mọi luật kiểm Ở MÁY CHỦ mỗi
// lượt (giao diện chỉ ẩn nút), theo customer-working-link-model.ts:
//  - Khách phải thuộc space đang mở + trong phạm vi xem theo vai (loadCustomerAccess — ngoài phạm vi / đã xoá = "không tồn tại").
//  - Dòng người gọi không xem được (Internal của người khác, mà người gọi không phải CEO / PIC) = như không tồn tại: sửa / đổi trạng thái /
//    xoá đều trả cùng câu "không tìm thấy", không lộ dòng có thật.
//  - Cờ `internal` tính lại từ ô Source mỗi lần lưu (đổi Source sang Internal → người không còn quyền sẽ không thấy dòng nữa).
//  - OGS-359: chặn URL trùng trong cùng khách (so theo normalizeWorkingLinkUrl, tính cả dòng Closed / Internal người gọi không thấy) khi Thêm
//    và khi Sửa đổi URL. Không có ràng buộc trong DB: dữ liệu cũ đang trùng giữ nguyên; 2 người thêm cùng lúc có thể lọt trùng (chấp nhận).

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
  const link = await db.customerWorkingLink.findUnique({
    where: { id: linkId },
    select: { id: true, customerId: true, name: true, url: true, values: true, internal: true, createdById: true },
  });
  if (!link) throw new ActionError(WORKING_LINK_MSG.notFound);
  const { sid, customer } = await scopedCustomer(session, spaceId, link.customerId);
  const actor = await loadWorkingLinkActor(session);
  if (!canSeeWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.notFound);
  return { sid, customer, link, actor };
}

/** Ô Person chỉ giữ người dùng có thật. */
async function keepRealPeople(columns: readonly WorkingLinkColumn[], values: WorkingLinkInput["values"]): Promise<WorkingLinkInput["values"]> {
  const personCols = columns.filter((c) => c.type === "PERSON" && Array.isArray(values[c.id]));
  const ids = [...new Set(personCols.flatMap((c) => values[c.id] as string[]))];
  if (ids.length === 0) return values;
  const real = new Set((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((u) => u.id));
  const out = { ...values };
  for (const c of personCols) {
    const kept = (out[c.id] as string[]).filter((id) => real.has(id));
    if (kept.length > 0) out[c.id] = kept;
    else delete out[c.id];
  }
  return out;
}

const revalidate = (sid: string) => revalidatePath(`/spaces/${sid}/customers`);

/** URL đã có ở dòng khác của cùng khách (kể cả Closed, Internal) → chặn, câu báo không nêu tên dòng đã có. */
async function assertUrlNotDuplicate(customerId: string, url: string, exceptLinkId: string | null): Promise<void> {
  const others = await db.customerWorkingLink.findMany({
    where: { customerId, ...(exceptLinkId ? { id: { not: exceptLinkId } } : {}) },
    select: { url: true },
  });
  if (hasDuplicateWorkingLinkUrl(url, others.map((o) => o.url))) throw new ActionError(WORKING_LINK_MSG.duplicate);
}

/** Thêm 1 dòng: Status Active (nếu form không chọn), ghi người thêm = người gọi, ngày thêm = lúc lưu. */
export async function createCustomerWorkingLink(spaceId: string, customerId: string, draft: WorkingLinkDraft): Promise<{ id: string }> {
  const session = await requireAuth();
  const { sid, customer } = await scopedCustomer(session, spaceId, customerId);
  const actor = await loadWorkingLinkActor(session);
  if (!canAddWorkingLink(actor)) throw new ActionError(WORKING_LINK_MSG.addDenied);
  const columns = await loadWorkingLinkColumns();
  const parsed = parseWorkingLinkInput(columns, draft);
  if ("error" in parsed) throw new ActionError(parsed.error);
  await assertUrlNotDuplicate(customer.id, parsed.value.url, null);
  const values = await keepRealPeople(columns, parsed.value.values);
  const created = await db.customerWorkingLink.create({
    data: {
      customerId: customer.id,
      name: parsed.value.name,
      url: parsed.value.url,
      values: values as Prisma.InputJsonValue,
      internal: parsed.value.internal,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  revalidate(sid);
  return { id: created.id };
}

/** Sửa các ô của dòng. Cột không có trong form giữ giá trị cũ. Đổi Source sang Internal → người không còn quyền sẽ không thấy dòng nữa. */
export async function updateCustomerWorkingLink(spaceId: string, linkId: string, draft: WorkingLinkDraft): Promise<void> {
  const session = await requireAuth();
  const { sid, customer, link, actor } = await visibleLink(session, spaceId, linkId);
  if (!canEditWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.editDenied);
  const columns = await loadWorkingLinkColumns();
  const parsed = parseWorkingLinkInput(columns, draft, { name: link.name, url: link.url, values: readValues(link.values) });
  if ("error" in parsed) throw new ActionError(parsed.error);
  // Chỉ kiểm khi đổi URL: dòng cũ đang trùng vẫn sửa được các ô khác.
  if (normalizeWorkingLinkUrl(parsed.value.url) !== normalizeWorkingLinkUrl(link.url)) await assertUrlNotDuplicate(link.customerId, parsed.value.url, link.id);
  const values = await keepRealPeople(columns, parsed.value.values);
  await db.customerWorkingLink.update({
    where: { id: link.id },
    data: { name: parsed.value.name, url: parsed.value.url, values: values as Prisma.InputJsonValue, internal: parsed.value.internal },
  });
  revalidate(sid);
}

/** Đổi Status Active ↔ Closed (lựa chọn có key active / closed của cột Status). */
export async function setCustomerWorkingLinkStatus(spaceId: string, linkId: string, status: "active" | "closed"): Promise<void> {
  const session = await requireAuth();
  if (!isStatusKey(status)) throw new ActionError(WORKING_LINK_MSG.statusInvalid);
  const { sid, customer, link, actor } = await visibleLink(session, spaceId, linkId);
  if (!canEditWorkingLink(actor, customer.ownerId, link)) throw new ActionError(WORKING_LINK_MSG.editDenied);
  const columns = await loadWorkingLinkColumns();
  const col = columnByKey(columns, "status");
  const opt = optionByKey(col, status);
  if (!col || !opt) throw new ActionError(WORKING_LINK_MSG.statusInvalid);
  const values = { ...readValues(link.values), [col.id]: opt.id };
  await db.customerWorkingLink.update({ where: { id: link.id }, data: { values: values as Prisma.InputJsonValue } });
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

/**
 * OGS-359 — đọc 1 trang bảng Working link của Client Studio (đổi ô tìm / lọc, "Tải thêm", nạp lại sau khi sửa). customerId null = Tất cả
 * khách người xem thấy. Quyền như mở trang: vai vào được màn Khách hàng + thành viên space; khách ngoài phạm vi → "không tồn tại".
 */
export async function listCustomerWorkingLinks(
  spaceId: string,
  input: { customerId: string | null; query: unknown; cursor?: string | null; take?: number },
): Promise<WorkingLinkStudioPage> {
  const session = await requireAuth();
  if (!(await loadClientsViewer(session)).canEnter) throw new ActionError(SPACE_FORBIDDEN);
  const customerId = input?.customerId ?? null;
  if (customerId !== null && (typeof customerId !== "string" || !isId(customerId))) throw new ActionError(CUSTOMER_NOT_FOUND);
  const rows = await loadClientRows(session, spaceId);
  const cursor = parseStudioCursor(input?.cursor) ? (input.cursor as string) : null;
  const page = await loadWorkingLinkStudio(session, spaceId, rows, {
    customerId,
    query: parseStudioQuery(input?.query),
    cursor,
    take: clampStudioTake(input?.take),
  });
  if (!page) throw new ActionError(CUSTOMER_NOT_FOUND);
  return page;
}
