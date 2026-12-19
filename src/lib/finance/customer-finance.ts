import "server-only";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, assertSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { vnDateOnly } from "@/lib/vn-time";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { contractInclude, invoiceInclude, legInclude, toContractRow, toInvoiceRow, toLegRow } from "@/lib/finance/finance-queries";
import { docMissing, type ContractRow, type InvoiceRow, type LegRow } from "@/lib/finance/finance-model";

// Tab "Hợp đồng & Thanh toán" của hồ sơ khách (OGS-69 FIN-02, ?tab=finance) — CHỈ ĐỌC.
// Quyền: "Xem hợp đồng & thanh toán khách" (customer.finance.view) của space CRM chứa khách — kiểm Ở ĐÂY trước khi đọc.
// Hợp đồng = mọi hợp đồng / phụ lục của các dự án gắn khách (bảng nối CrmCustomerProject — OGS-61, dự án được ở space khác),
// kèm hóa đơn + chặng thu. Link sang /finance chỉ khi người xem có thêm quyền finance.view.

export interface CustomerFinanceInvoice extends InvoiceRow {
  unverified: boolean;
  legs: LegRow[];
}

export interface CustomerFinanceContract extends ContractRow {
  unverified: boolean;
  invoices: CustomerFinanceInvoice[];
}

export interface CustomerFinance {
  totals: { gross: number; received: number; outstanding: number };
  contracts: CustomerFinanceContract[];
  /** Có finance.view → mã CON / INV có link sang /finance. */
  canOpenFinance: boolean;
}

export const CUSTOMER_NOT_FOUND = "Không tìm thấy khách hàng";

export async function loadCustomerFinance(spaceId: string, customerId: string): Promise<CustomerFinance> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "customer.finance.view");
  const cid = assertId(customerId, "customerId");
  // OGS-174: khách ngoài phạm vi xem theo vai trò (team khác / People) → như không có.
  const customer = await db.crmCustomer.findFirst({ where: { AND: [{ id: cid, spaceId: sid }, customerViewWhere(session.user.workScope)] }, select: { id: true } });
  if (!customer) throw new ActionError(CUSTOMER_NOT_FOUND);

  const links = await db.crmCustomerProject.findMany({ where: { customerId: cid }, select: { projectId: true } });
  const projectIds = links.map((l) => l.projectId);
  const viewer = await financeViewerOf(session.user.id);
  if (projectIds.length === 0) return { totals: { gross: 0, received: 0, outstanding: 0 }, contracts: [], canOpenFinance: viewer.canView };

  const today = vnDateOnly();
  const contracts = await db.finContract.findMany({ where: { projectId: { in: projectIds } }, include: contractInclude, orderBy: { code: "asc" } });
  const contractIds = contracts.map((c) => c.id);
  const invoices = contractIds.length
    ? await db.finInvoice.findMany({ where: { contractId: { in: contractIds } }, include: invoiceInclude, orderBy: [{ issueDate: "asc" }, { code: "asc" }] })
    : [];
  const legs = invoices.length
    ? await db.finInvoiceLeg.findMany({ where: { invoiceId: { in: invoices.map((i) => i.id) } }, include: legInclude, orderBy: [{ date: "asc" }, { createdAt: "asc" }] })
    : [];

  const legsByInvoice = new Map<string, LegRow[]>();
  for (const l of legs) {
    const row = toLegRow(l);
    legsByInvoice.set(row.invoiceId, [...(legsByInvoice.get(row.invoiceId) ?? []), row]);
  }
  const invoicesByContract = new Map<string, CustomerFinanceInvoice[]>();
  const totals = { gross: 0, received: 0, outstanding: 0 };
  for (const inv of invoices) {
    const row = toInvoiceRow(inv, today);
    totals.received += row.received;
    totals.outstanding += row.outstanding;
    invoicesByContract.set(row.contractId, [
      ...(invoicesByContract.get(row.contractId) ?? []),
      { ...row, unverified: docMissing(row.docUrl), legs: legsByInvoice.get(row.id) ?? [] },
    ]);
  }
  const rows = contracts.map((c) => {
    const row = toContractRow(c, today);
    totals.gross += row.gross;
    return { ...row, unverified: docMissing(row.docUrl), invoices: invoicesByContract.get(row.id) ?? [] };
  });
  return { totals, contracts: rows, canOpenFinance: viewer.canView };
}
