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
import { viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { cutCollectionDetail, type CollectionCut } from "@/lib/crm/customer-overview-model";
import { brandContractProjectIds } from "@/lib/crm/brand-page-model";
import { brandIssuedProjectWhere } from "@/lib/crm/brand-page-server";

// Tab "Hợp đồng & Thanh toán" của hồ sơ khách (OGS-69 FIN-02, ?tab=finance) — CHỈ ĐỌC.
// Quyền: "Xem hợp đồng & thanh toán khách" (customer.finance.view) của space CRM chứa khách — kiểm Ở ĐÂY trước khi đọc.
// Hợp đồng = mọi hợp đồng / phụ lục của các dự án gắn khách (bảng nối CrmCustomerProject — OGS-61, dự án được ở space khác),
// kèm hóa đơn + chặng thu. Link sang /finance chỉ khi người xem có thêm quyền finance.view.
// OGS-170: không có quyền money.collected.view → bỏ hẳn các khoá thu tiền (Đã thu, Còn phải thu, trạng thái thanh toán, quá hạn, chặng thu)
// ở ô tổng, từng hợp đồng, từng hóa đơn (cutCollectionDetail — customer-overview-model.ts). Giá trị hợp đồng vẫn giữ.
// OGS-211: khối Hợp đồng & Thanh toán ở tab Phụ lục & PRJ của trang Nhãn (`brandId`) — chỉ hợp đồng của PRJ cấp từ Nhãn này + dự án của
// khách chưa gắn Nhãn nào (brandContractProjectIds — giả định G5). Quyền và cắt số giữ nguyên.

type FullInvoice = InvoiceRow & { unverified: boolean; legs: LegRow[] };
type FullContract = ContractRow & { unverified: boolean };
type FullTotals = { gross: number; received: number; outstanding: number };

/** Hóa đơn — không có quyền money.collected.view thì không có received / outstanding / daysOverdue / paymentStatus / overReceived / legs. */
export type CustomerFinanceInvoice = CollectionCut<FullInvoice>;

/** Hợp đồng — không có quyền money.collected.view thì không có received / outstanding / daysOverdue / paymentStatus. */
export type CustomerFinanceContract = CollectionCut<FullContract> & { invoices: CustomerFinanceInvoice[] };

export interface CustomerFinance {
  totals: CollectionCut<FullTotals>;
  contracts: CustomerFinanceContract[];
  /** Có finance.view → mã CON / INV có link sang /finance. */
  canOpenFinance: boolean;
  /** Có quyền money.collected.view (OGS-170) — false thì dữ liệu đã bỏ các khoá thu tiền. */
  canSeeMoney: boolean;
}

export const CUSTOMER_NOT_FOUND = "Không tìm thấy khách hàng";

/** Dự án của khách giữ lại cho trang Nhãn: PRJ cấp từ Nhãn + dự án chưa cấp từ phụ lục / hợp đồng nào. */
async function brandProjectIds(customerId: string, brandId: string, projectIds: string[]): Promise<string[]> {
  if (projectIds.length === 0) return [];
  const [rows, fromBrand] = await Promise.all([
    db.spaceProject.findMany({
      where: { id: { in: projectIds } },
      select: { id: true, annexId: true, contractId: true, issuedAnnex: { select: { id: true } } },
    }),
    db.spaceProject.findMany({ where: { AND: [{ id: { in: projectIds } }, brandIssuedProjectWhere(customerId, brandId)] }, select: { id: true } }),
  ]);
  const mine = new Set(fromBrand.map((p) => p.id));
  return brandContractProjectIds(rows.map((p) => ({ id: p.id, issued: !!(p.annexId || p.contractId || p.issuedAnnex), fromBrand: mine.has(p.id) })));
}

export async function loadCustomerFinance(spaceId: string, customerId: string, opts: { brandId?: string } = {}): Promise<CustomerFinance> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "customer.finance.view");
  const cid = assertId(customerId, "customerId");
  // OGS-174: khách ngoài phạm vi xem theo vai trò (team khác / People) → như không có.
  const customer = await db.crmCustomer.findFirst({ where: { AND: [{ id: cid, spaceId: sid }, customerViewWhere(session.user.workScope)] }, select: { id: true } });
  if (!customer) throw new ActionError(CUSTOMER_NOT_FOUND);

  const links = await db.crmCustomerProject.findMany({ where: { customerId: cid }, select: { projectId: true } });
  const linked = links.map((l) => l.projectId);
  const projectIds = opts.brandId ? await brandProjectIds(cid, opts.brandId, linked) : linked;
  const [viewer, canSee] = await Promise.all([financeViewerOf(session.user.id), viewerCanSeeMoney(session.user.id)]);
  return buildFinance(projectIds, canSee, viewer.canView);
}

/**
 * OGS-212 — khối Hợp đồng & Thanh toán của 1 dự án khách (tab Phụ lục & file, Chi tiết số liệu ở Tổng quan): cùng dữ liệu + cắt theo quyền như
 * tab của hồ sơ khách, chỉ hợp đồng / phụ lục / hóa đơn gắn PRJ này. Nơi gọi đã kiểm quyền xem tab / xem tiền (client-project-server.ts).
 */
export async function loadProjectFinance(userId: string, projectId: string): Promise<CustomerFinance> {
  const [viewer, canSee] = await Promise.all([financeViewerOf(userId), viewerCanSeeMoney(userId)]);
  return buildFinance([projectId], canSee, viewer.canView);
}

async function buildFinance(projectIds: string[], canSee: boolean, canOpenFinance: boolean): Promise<CustomerFinance> {
  if (projectIds.length === 0) {
    return { totals: cutCollectionDetail({ gross: 0, received: 0, outstanding: 0 }, canSee), contracts: [], canOpenFinance, canSeeMoney: canSee };
  }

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
  const invoicesByContract = new Map<string, FullInvoice[]>();
  const totals = { gross: 0, received: 0, outstanding: 0 };
  for (const inv of invoices) {
    const row = toInvoiceRow(inv, today);
    // Đọc theo danh sách hợp đồng nên luôn có hợp đồng (hóa đơn "Không gắn" hợp đồng — OGS-203 — không thuộc khối này).
    if (!row.contractId) continue;
    totals.received += row.received;
    totals.outstanding += row.outstanding;
    invoicesByContract.set(row.contractId, [
      ...(invoicesByContract.get(row.contractId) ?? []),
      { ...row, unverified: docMissing(row.docUrl), legs: legsByInvoice.get(row.id) ?? [] },
    ]);
  }
  const rows = contracts.map((c): CustomerFinanceContract => {
    const row = toContractRow(c, today);
    totals.gross += row.gross;
    return {
      ...cutCollectionDetail({ ...row, unverified: docMissing(row.docUrl) }, canSee),
      invoices: (invoicesByContract.get(row.id) ?? []).map((inv) => cutCollectionDetail(inv, canSee)),
    };
  });
  return { totals: cutCollectionDetail(totals, canSee), contracts: rows, canOpenFinance, canSeeMoney: canSee };
}
