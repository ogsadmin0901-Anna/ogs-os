"use server";

import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { FIN_MSG, type InvoiceRow } from "@/lib/finance/finance-model";
import { loadInvoiceDrawer } from "@/lib/finance/finance-queries";
import type { InvoiceDrawerData } from "@/lib/finance/revenue-tab-model";

// OGS-402 — đọc dữ liệu drawer chi tiết hóa đơn (tab Doanh thu & Hóa đơn). Chỉ đọc; loader tự kiểm finance.view trước khi đọc
// (không có quyền → ActionError, không trả số nào).

export async function getInvoiceDrawer(invoiceId: string): Promise<InvoiceDrawerData<InvoiceRow>> {
  if (!isId(invoiceId)) throw new ActionError(FIN_MSG.notFound);
  return loadInvoiceDrawer(invoiceId);
}
