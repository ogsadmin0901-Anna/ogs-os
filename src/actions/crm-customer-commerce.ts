"use server";

// Tab "Vận hành thương mại" của hồ sơ khách (OGS-210): 3 hồ sơ vận hành (E-commerce, Social/DTC, Cross-border — OGS-80) của KHÁCH ĐANG
// XEM, dùng lại listCommerceOps của /commerce lọc sẵn theo khách (/commerce giữ nguyên 7 tab).
// Quyền (spec mục 8) — kiểm Ở MÁY CHỦ trong action (trang cũng kiểm khi vẽ tab):
//  - commerce.view (requireCommerceView — chặn cả agent / MCP) VÀ vai CEO / Manager / Staff (canSeeCommerceTab — chỉ Finance → chặn);
//  - xem được hồ sơ khách này (thành viên space CRM + phạm vi khách OGS-174).
// Nút Tạo / Sửa theo commerce.manage như /commerce (action của /commerce tự kiểm lại).

import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { requireCommerceView } from "@/lib/commerce/commerce-access";
import { ct } from "@/lib/commerce/commerce-i18n";
import { COMMERCE_TAB_KEYS, type CommerceTab } from "@/lib/commerce/commerce-catalog";
import type { OpsRecordRow } from "@/lib/commerce/commerce-ops-types";
import { canSeeCommerceTab } from "@/lib/crm/customer-profile-model";
import { listCommerceOps } from "@/actions/commerce-ops";

export interface CustomerCommerceOps {
  rows: Record<CommerceTab, OpsRecordRow[]>;
  /** commerce.manage — nút Tạo / Sửa / Lưu trữ như /commerce. */
  canManage: boolean;
}

export async function getCustomerCommerceOps(spaceId: string, customerId: string): Promise<CustomerCommerceOps> {
  const { session, viewer } = await requireCommerceView();
  if (!canSeeCommerceTab(session.user.workScope, viewer.canView)) throw new ActionError(ct("msg.forbidden"));
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({ where: { AND: [{ id, spaceId: access.spaceId }, access.customerWhere] }, select: { id: true } });
  if (!customer) throw new ActionError("Khách hàng không thuộc space này");
  const filter = { customerId: customer.id, projectId: "", picUserId: "", archived: false };
  const lists = await Promise.all(COMMERCE_TAB_KEYS.map((tab) => listCommerceOps(tab, filter)));
  const rows = Object.fromEntries(COMMERCE_TAB_KEYS.map((tab, i) => [tab, lists[i].rows])) as Record<CommerceTab, OpsRecordRow[]>;
  return { rows, canManage: viewer.canManage };
}
