// OGS-447 — Đã thu / Còn phải thu của khách theo HÓA ĐƠN của khách (kể cả hóa đơn chưa gắn hợp đồng — vd nhập từ file FO khi OS chưa có
// Contract_ID), thay cho đường cũ dự án → hợp đồng → hóa đơn. THUẦN — test: customer-invoice-money-model.test.ts. Lớp DB: customer-money.ts
// (loadCustomerInvoiceMoney — lọc bằng invoiceClientsWhere của finance-scope.ts, đúng điều kiện lọc Client của tab Tài chính).
//  - Hóa đơn thuộc khách: khách lưu ở hóa đơn; chưa lưu khách → khách gắn dự án của hóa đơn (không có dự án thì dự án của hợp đồng), gồm
//    khách của phụ lục cấp ra dự án. Mọi hóa đơn (không chỉ dự án đang chạy), không theo kỳ.
//  - Mỗi hóa đơn tính 1 lần: thuộc nhiều khách đang xem → tính cho khách đứng trước trong danh sách.
//  - Đã thu / Còn phải thu mỗi hóa đơn = invoiceFacts (luật D9: chỉ lần thu đích OGS đã nối giao dịch NH chiều Vào) — cùng công thức tab Tài chính.
//  - Tách phần đã thu trên hóa đơn Đặt cọc / Thu hộ (TK 3388) như OGS-378 (clientFinance trừ khỏi Đã thu).

import { invoiceFacts, type InvoiceInput } from "@/lib/finance/finance-formulas";
import { heldMoneyKind } from "@/lib/crm/clients-overview-model";

/** Khách suy ra được từ 1 dự án: khách gắn dự án (crm_customer_project) + khách của phụ lục cấp ra dự án. */
export interface ProjectClients {
  customerIds: readonly string[];
}

export interface CustomerInvoiceInput extends InvoiceInput {
  /** Khách lưu ở hóa đơn (OGS-203); null = hóa đơn cũ → suy qua dự án. */
  customerId: string | null;
  revenueType: string;
  /** Dự án lưu ở hóa đơn (null = chưa lưu / "Không gắn"). */
  project: ProjectClients | null;
  /** Dự án của hợp đồng của hóa đơn (hóa đơn chưa gắn hợp đồng / hợp đồng chưa có dự án → null). */
  contractProject: ProjectClients | null;
}

export interface CustomerInvoiceMoney {
  /** Đã thu của mọi hóa đơn (gồm cả Đặt cọc, Thu hộ). */
  received: number;
  /** Tổng còn nợ (gồm VAT − đã thu) trên các hóa đơn — âm khi thu thừa, như tab Tài chính. */
  outstanding: number;
  /** Phần `received` trên hóa đơn Đặt cọc / Thu hộ (OGS-378). */
  depositReceived: number;
  collectionReceived: number;
  /** Số hóa đơn đã tính. */
  invoices: number;
}

export const EMPTY_CUSTOMER_INVOICE_MONEY: CustomerInvoiceMoney = { received: 0, outstanding: 0, depositReceived: 0, collectionReceived: 0, invoices: 0 };

/**
 * Khách (trong `order`) của 1 hóa đơn — cùng luật invoiceScope: khách lưu ở hóa đơn thắng; chưa lưu → dự án của hóa đơn, không có dự án thì
 * dự án của hợp đồng. Nhiều khách khớp → khách đứng trước trong `order`. Không khách nào → null.
 */
export function invoiceOwnerCustomer(inv: Pick<CustomerInvoiceInput, "customerId" | "project" | "contractProject">, order: readonly string[]): string | null {
  if (inv.customerId) return order.includes(inv.customerId) ? inv.customerId : null;
  const project = inv.project ?? inv.contractProject;
  if (!project) return null;
  const ids = new Set(project.customerIds);
  return order.find((id) => ids.has(id)) ?? null;
}

/** Cộng tiền hóa đơn theo khách (mỗi hóa đơn 1 lần). Khách không có hóa đơn nào vẫn có dòng rỗng. */
export function sumCustomerInvoiceMoney(
  invoices: readonly CustomerInvoiceInput[],
  customerIds: readonly string[],
  today: Date,
): Map<string, CustomerInvoiceMoney> {
  const out = new Map<string, CustomerInvoiceMoney>(customerIds.map((id) => [id, { ...EMPTY_CUSTOMER_INVOICE_MONEY }]));
  for (const inv of invoices) {
    const owner = invoiceOwnerCustomer(inv, customerIds);
    const m = owner ? out.get(owner) : undefined;
    if (!m) continue;
    const f = invoiceFacts(inv, today);
    m.received += f.received;
    m.outstanding += f.outstanding;
    m.invoices += 1;
    const held = heldMoneyKind(inv.revenueType);
    if (held === "deposit") m.depositReceived += f.received;
    else if (held === "collection") m.collectionReceived += f.received;
  }
  return out;
}

/** Cộng nhiều khách thành 1 (Tổng quan danh mục). */
export function totalCustomerInvoiceMoney(rows: Iterable<CustomerInvoiceMoney>): CustomerInvoiceMoney {
  const t = { ...EMPTY_CUSTOMER_INVOICE_MONEY };
  for (const r of rows) {
    t.received += r.received;
    t.outstanding += r.outstanding;
    t.depositReceived += r.depositReceived;
    t.collectionReceived += r.collectionReceived;
    t.invoices += r.invoices;
  }
  return t;
}
