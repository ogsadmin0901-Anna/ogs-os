"use server";

import { db } from "@/lib/db";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { ActionError } from "@/lib/action-error";

// Hồ sơ khách (OGS-58): tương tác gần nhất (thẻ Tổng quan). Dự án / việc của khách lấy từ getCustomerWork (OGS-61).
// Quyền: THÀNH VIÊN space CRM (requireSales).

export interface CustomerLastInteraction {
  /** ISO */
  at: string;
  /** Hoạt động: CALL / MEETING / EMAIL / MESSAGE / VISIT / NOTE; bình luận về khách: COMMENT. */
  kind: string;
}

async function customerInSpace(spaceId: string, customerId: string) {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const found = await db.crmCustomer.findFirst({ where: { AND: [{ id, spaceId: access.spaceId }, access.customerWhere] }, select: { id: true } });
  if (!found) throw new ActionError("Khách hàng không thuộc space này");
  return { id };
}

/** Tương tác gần nhất với khách: hoạt động chăm sóc hoặc bình luận về khách (lấy cái mới hơn). null = chưa có. */
export async function getCustomerLastInteraction(spaceId: string, customerId: string): Promise<CustomerLastInteraction | null> {
  const { id } = await customerInSpace(spaceId, customerId);
  const [activity, comment] = await Promise.all([
    db.customerActivity.findFirst({ where: { customerId: id }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true, type: true } }),
    db.comment.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  if (!activity && !comment) return null;
  if (activity && (!comment || activity.occurredAt >= comment.createdAt)) return { at: activity.occurredAt.toISOString(), kind: activity.type };
  return { at: comment!.createdAt.toISOString(), kind: "COMMENT" };
}
