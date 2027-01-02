import type { FinRevenueType, Prisma } from "@prisma/client";
import { countsAsRevenue, INVESTMENT_ACCOUNT_CODE, LEG_ROUTES, legReachesOgs, REVENUE_TYPES } from "@/lib/finance/finance-catalog";
import { FIN_NONE } from "@/lib/finance/finance-filter-model";

export { INVESTMENT_ACCOUNT_CODE };

// Lọc Client / Brand của Finance V6.3 (OGS-201) — điều kiện Prisma THUẦN (không đụng DB), dùng chung trang /finance, tab P&L và file xuất.
// Không đổi DB (Anna 21/12, Q4): Client / Brand của hóa đơn, khoản chi, hợp đồng, việc suy ra qua DỰ ÁN gắn với nó:
//  - Hóa đơn → hợp đồng → dự án. Khoản chi → hợp đồng (nếu có) → dự án. Việc → nhóm dự án (epic) của việc hoặc của việc cha → dự án.
//  - Brand của dự án = Nhãn lưu ở dự án (space_project.brand_id — OGS-218, ghi lúc cấp PRJ theo phụ lục / hợp đồng), hoặc nhãn của phụ lục
//    V6.3 cấp ra dự án đó (space_project.annex_id hoặc annexes.project_id — OGS-177) cho dự án cũ trống cột.
//  - Client của dự án = khách gắn dự án (crm_customer_project — như tab P&L / hồ sơ khách) hoặc khách của phụ lục cấp ra dự án.
//  - "Không gắn" (FIN_NONE) = không suy ra được: không có dự án, hoặc dự án không có Brand / Client.
// Test: finance-scope.test.ts.

export interface ScopeFilter {
  client: string | null;
  brand: string | null;
}

/** Dự án có Brand = `brandId`. */
function projectBrandIs(brandId: string): Prisma.SpaceProjectWhereInput {
  return { OR: [{ brandId }, { brandId: null, OR: [{ annex: { is: { brandId } } }, { issuedAnnex: { is: { brandId } } }] }] };
}

/**
 * Dự án KHÔNG có Brand: trống cột Nhãn (OGS-218) và không gắn phụ lục V6.3 theo cả 2 chiều (phụ lục luôn có brand_id). Viết dạng khẳng
 * định (cột NULL / quan hệ rỗng) thay cho NOT { … } — NOT trên quan hệ có thể rỗng dễ loại mất dòng NULL (Review OGS-201).
 */
const PROJECT_NO_BRAND: Prisma.SpaceProjectWhereInput = { brandId: null, annexId: null, issuedAnnex: { is: null } };

/** 1 khách (`"C1"`) hoặc nhiều khách (`{ in: [...] }`) — OGS-447: khối Tài chính khách hàng lọc nhiều khách 1 lần. */
type ClientMatch = string | { in: string[] };

/** Dự án có Client = `customerId` (hoặc thuộc 1 trong các khách). */
function projectClientIs(customerId: ClientMatch): Prisma.SpaceProjectWhereInput {
  return {
    OR: [{ crmCustomerLinks: { some: { customerId } } }, { annex: { is: { clientId: customerId } } }, { issuedAnnex: { is: { clientId: customerId } } }],
  };
}

/** Hóa đơn của khách (khách lưu ở hóa đơn; chưa lưu khách → suy qua dự án của hóa đơn / hợp đồng) — cùng luật ô Client của invoiceScope. */
function invoiceClientIs(customerId: ClientMatch): Prisma.FinInvoiceWhereInput {
  return { OR: [{ customerId }, { customerId: null, ...invoiceProjectIs(projectClientIs(customerId)) }] };
}

/**
 * OGS-447 — hóa đơn của 1 trong các khách `customerIds`, ĐÚNG điều kiện lọc Client của tab Tài chính (invoiceScope): hóa đơn ghi thẳng
 * khách, hoặc chưa ghi khách mà dự án (của hóa đơn, không có thì của hợp đồng) gắn khách. Không theo kỳ. Danh sách rỗng → không hóa đơn nào.
 * Khối Tài chính khách hàng (Client 360) và Tổng quan danh mục dùng để Đã thu / Còn phải thu khớp tab Tài chính.
 */
export function invoiceClientsWhere(customerIds: readonly string[]): Prisma.FinInvoiceWhereInput {
  if (customerIds.length === 0) return { id: { in: [] } };
  return invoiceClientIs(customerIds.length === 1 ? customerIds[0] : { in: [...customerIds] });
}

/** Dự án KHÔNG có Client: không gắn khách, không gắn phụ lục (phụ lục luôn có client_id). */
const PROJECT_NO_CLIENT: Prisma.SpaceProjectWhereInput = { crmCustomerLinks: { none: {} }, annexId: null, issuedAnnex: { is: null } };

/**
 * Điều kiện trên "dự án của bản ghi" cho từng ô đang lọc: `match` = dự án phải khớp; `none` = bản ghi không có dự án HOẶC dự án của nó
 * thoả `lacks` (không có Client / Brand).
 */
type ProjectCondition = { kind: "match"; where: Prisma.SpaceProjectWhereInput } | { kind: "none"; lacks: Prisma.SpaceProjectWhereInput };

export function projectConditions(f: ScopeFilter): ProjectCondition[] {
  const out: ProjectCondition[] = [];
  if (f.client) out.push(f.client === FIN_NONE ? { kind: "none", lacks: PROJECT_NO_CLIENT } : { kind: "match", where: projectClientIs(f.client) });
  if (f.brand) out.push(f.brand === FIN_NONE ? { kind: "none", lacks: PROJECT_NO_BRAND } : { kind: "match", where: projectBrandIs(f.brand) });
  return out;
}

/** Hợp đồng theo Client / Brand (qua dự án của hợp đồng). null = không lọc. "Không gắn" gồm cả hợp đồng chưa có dự án (projectId NULL). */
export function contractScope(f: ScopeFilter): Prisma.FinContractWhereInput | null {
  const conds = projectConditions(f);
  if (conds.length === 0) return null;
  return {
    AND: conds.map(
      (c): Prisma.FinContractWhereInput =>
        c.kind === "match" ? { project: { is: c.where } } : { OR: [{ projectId: null }, { project: { is: c.lacks } }] },
    ),
  };
}

/**
 * Hóa đơn. OGS-203: hóa đơn có Khách hàng + Dự án riêng (hợp đồng / dự án "Không gắn" được):
 *  - Dự án của hóa đơn = dự án lưu ở hóa đơn; hóa đơn chưa lưu dự án (hóa đơn cũ, hoặc chọn "Không gắn") → dự án của hợp đồng (nếu có).
 *  - Client: khách lưu ở hóa đơn; hóa đơn chưa lưu khách (hóa đơn cũ) → suy qua dự án như OGS-201.
 *  - "Không gắn": không có khách lưu ở hóa đơn VÀ dự án (của hóa đơn / hợp đồng) không có Client; Brand tương tự (Brand luôn qua dự án).
 */
export function invoiceScope(f: ScopeFilter): Prisma.FinInvoiceWhereInput | null {
  const parts: Prisma.FinInvoiceWhereInput[] = [];
  if (f.client) {
    parts.push(
      f.client === FIN_NONE
        ? { customerId: null, ...invoiceProjectLacks(PROJECT_NO_CLIENT) }
        : invoiceClientIs(f.client),
    );
  }
  if (f.brand) parts.push(f.brand === FIN_NONE ? invoiceProjectLacks(PROJECT_NO_BRAND) : invoiceProjectIs(projectBrandIs(f.brand)));
  return parts.length === 0 ? null : { AND: parts };
}

/** Dự án của hóa đơn (dự án lưu ở hóa đơn, không có thì dự án của hợp đồng) thoả `p`. */
function invoiceProjectIs(p: Prisma.SpaceProjectWhereInput): Prisma.FinInvoiceWhereInput {
  return { OR: [{ project: { is: p } }, { projectId: null, contract: { is: { project: { is: p } } } }] };
}

/** Hóa đơn không có dự án (cả ở hóa đơn lẫn hợp đồng) HOẶC dự án của nó thoả `lacks` — viết khẳng định, không NOT trên quan hệ rỗng. */
function invoiceProjectLacks(lacks: Prisma.SpaceProjectWhereInput): Prisma.FinInvoiceWhereInput {
  return {
    OR: [
      { project: { is: lacks } },
      { projectId: null, contractId: null },
      { projectId: null, contract: { is: { OR: [{ projectId: null }, { project: { is: lacks } }] } } },
    ],
  };
}

/** Khoản chi: không gắn hợp đồng = không có dự án → chỉ khớp khi mọi ô đang lọc là "Không gắn". */
export function expenseScope(f: ScopeFilter): Prisma.FinExpenseWhereInput | null {
  const c = contractScope(f);
  if (!c) return null;
  const allNone = projectConditions(f).every((x) => x.kind === "none");
  return allNone ? { OR: [{ contractId: null }, { contract: { is: c } }] } : { contract: { is: c } };
}

/** Việc: dự án = dự án của nhóm (epic) chính việc đó hoặc của việc cha. */
export function workItemScope(f: ScopeFilter): Prisma.WorkItemWhereInput | null {
  const conds = projectConditions(f);
  if (conds.length === 0) return null;
  const viaProject = (p: Prisma.SpaceProjectWhereInput): Prisma.WorkItemWhereInput => ({
    OR: [{ projectGroup: { is: { project: { is: p } } } }, { parent: { is: { projectGroup: { is: { project: { is: p } } } } } }],
  });
  // "Không gắn": chính việc không phải epic của dự án có Client / Brand, VÀ việc cha (nếu có) cũng vậy.
  const ownLacks = (lacks: Prisma.SpaceProjectWhereInput): Prisma.WorkItemWhereInput => ({
    OR: [{ projectGroup: { is: null } }, { projectGroup: { is: { project: { is: lacks } } } }],
  });
  const lacking = (lacks: Prisma.SpaceProjectWhereInput): Prisma.WorkItemWhereInput => ({
    AND: [ownLacks(lacks), { OR: [{ parentId: null }, { parent: { is: ownLacks(lacks) } }] }],
  });
  return { AND: conds.map((c) => (c.kind === "match" ? viaProject(c.where) : lacking(c.lacks))) };
}

// ---------- Điều kiện ngày / trạng thái dùng chung (Review OGS-201) ----------

/** Ngày "YYYY-MM-DD" → Date UTC-midnight (quy ước cột @db.Date). */
export const dbDay = (ymdText: string) => new Date(`${ymdText}T00:00:00.000Z`);

/**
 * Hóa đơn theo From–To: ngày hóa đơn trong khoảng HOẶC chưa có ngày (ngày xuất không bắt buộc) — để hóa đơn chưa có ngày vẫn hiện, mở
 * và sửa được ở Revenue & Invoice.
 */
export function invoiceDateWhere(from: string, to: string): Prisma.FinInvoiceWhereInput {
  return { OR: [{ issueDate: { gte: dbDay(from), lte: dbDay(to) } }, { issueDate: null }] };
}

/**
 * OGS-402 (G1): hóa đơn của tab Doanh thu & Hóa đơn theo kỳ = ngày ghi nhận doanh thu trong khoảng; chưa có ngày ghi nhận → ngày hóa đơn
 * trong khoảng; chưa có cả 2 ngày → vẫn hiện (để mở / sửa được, như invoiceDateWhere).
 */
export function recognitionDateWhere(from: string, to: string): Prisma.FinInvoiceWhereInput {
  const range = { gte: dbDay(from), lte: dbDay(to) };
  return {
    OR: [{ revenueRecognitionDate: range }, { revenueRecognitionDate: null, issueDate: range }, { revenueRecognitionDate: null, issueDate: null }],
  };
}

/**
 * OGS-401 (D1): hóa đơn có ngày tính doanh thu trong khoảng — ngày ghi nhận trong khoảng, hoặc trống ngày ghi nhận và ngày hóa đơn trong
 * khoảng (revenue-recognition.ts revenueDateOf). Trống cả 2 → không vào kỳ nào. MỘT điều kiện cho Tổng quan, tab P&L, file xuất P&L và
 * CEO Command Center. `range` dạng lọc ngày của Prisma (gte + lte | lt).
 */
export function revenueDateWhere(range: Prisma.DateTimeFilter): Prisma.FinInvoiceWhereInput {
  return { OR: [{ revenueRecognitionDate: range }, { revenueRecognitionDate: null, issueDate: range }] };
}

/** Việc FIN theo From–To (theo hạn): hạn trong khoảng HOẶC chưa có hạn — việc chưa có hạn vẫn hiện ở tab Tasks (xếp cuối). */
export function taskDeadlineWhere(from: string, to: string): Prisma.WorkItemWhereInput {
  return { OR: [{ deadline: { gte: dbDay(from), lte: dbDay(to) } }, { deadline: null }] };
}

/**
 * Hóa đơn tính vào Phải thu (AR) tới ngày `to`: loại Doanh thu (countsAsRevenue — không gồm Đặt cọc, Thu hộ) có ngày hóa đơn ≤ To.
 * Dùng chung thẻ Phải thu của tab Dashboard (OGS-201) và ô Phải thu của Trang chủ Finance (OGS-197) để 2 số luôn bằng nhau.
 */
export function receivableInvoiceWhere(to: string): Prisma.FinInvoiceWhereInput {
  return { issueDate: { lte: dbDay(to) }, revenueType: { in: REVENUE_TYPES.filter(countsAsRevenue) as FinRevenueType[] } };
}

/** Chặng thu "đã về OGS" tới ngày `to` (như legCountsAsReceived): đích OGS + nối giao dịch NH chiều Vào + ngày chặng ≤ To. */
export function receivedLegWhere(to: string): Prisma.FinInvoiceLegWhereInput {
  return { route: { in: LEG_ROUTES.filter(legReachesOgs) }, date: { lte: dbDay(to) }, bankTransaction: { is: { direction: "IN" } } };
}

/**
 * OGS-403: khoản chi tính vào Phải trả (AP) tới ngày `to` = khoản chi ĐÃ DUYỆT có ngày chi ≤ To. Còn phải trả = gồm VAT − Σ đợt chi có Ngày
 * chi ≤ To (expense-payments.ts loadPayableFacts) — thay luật cũ "đã trả = đã nối giao dịch NH chiều Ra". Khoản chưa duyệt chưa là công nợ.
 */
export function payableExpenseWhere(to: string): Prisma.FinExpenseWhereInput {
  return { date: { lte: dbDay(to) }, approvalStatus: "DA_DUYET" };
}

/**
 * OGS-446: khoản chi KHÔNG phải tiền gửi / đầu tư — Sub-category (nếu có) khác TK 1281 và Account override (nếu có) khác 1281. Viết dạng
 * khẳng định (NULL hoặc khác) thay cho NOT { … } để không loại mất dòng có cột NULL. Dùng chung P&L (PNL_EXPENSE_WHERE) và Ngân sách
 * Cost Center (finance-v63-queries.ts loadExpenseBudget).
 */
export const NON_INVESTMENT_EXPENSE_WHERE: Prisma.FinExpenseWhereInput = {
  AND: [
    { OR: [{ accountOverride: null }, { accountOverride: { not: INVESTMENT_ACCOUNT_CODE } }] },
    { OR: [{ subCategoryId: null }, { subCategory: { is: { accountCode: { not: INVESTMENT_ACCOUNT_CODE } } } }] },
  ],
};

/**
 * OGS-203: khoản chi được tính vào P&L (tab P&L, Dashboard, file xuất) — khoản chi cũ chưa có Sub-category ("Chưa phân loại") vẫn tính như
 * trước; có Sub-category thì theo cột "Ghi P&L" (in_pnl = false: account 3335, 3331, 242, 1281 → không tính).
 * OGS-432: khoản chi nhập từ sheet 04 FO có Account override (242, 1281…) hoặc FO ghi "Không ghi P&L" (exclude_from_pnl = true) → không tính.
 * OGS-446: Payroll (334, 3383 — lương, BHXH, freelancer) nay "Ghi P&L = Có" (file prisma/sql/2027-01-02-ogs446-pnl-khop-fo.sql) → vào dòng
 * Chi phí nhân sự / Chi phí trực tiếp (CC01) — pnl-model.ts pnlLineOfExpense. Thuế nộp thay (PIT 3335, GTGT 3331) vẫn không tính để không
 * đếm 2 lần. Tiền gửi / đầu tư (TK 1281) luôn bị loại (NON_INVESTMENT_EXPENSE_WHERE), kể cả khi ai đó bật "Ghi P&L" cho Sub-category đó.
 */
export const PNL_EXPENSE_WHERE: Prisma.FinExpenseWhereInput = {
  excludeFromPnl: false,
  // OGS-448: khoản chi trả trước có lịch phân bổ không tính cả số theo ngày chi — P&L cộng phần phân bổ từng tháng (PREPAID_EXPENSE_WHERE).
  OR: [{ prepaidMonths: null }, { prepaidStartMonth: null }, { prepaidMonths: { lte: 0 } }],
  AND: [{ OR: [{ subCategoryId: null }, { subCategory: { is: { inPnl: true } } }] }, NON_INVESTMENT_EXPENSE_WHERE],
};

/**
 * OGS-448 (Anna chốt 02/01/2027 18:48): khoản chi trả trước có lịch phân bổ (Số tháng phân bổ > 0 + Phân bổ từ tháng) — P&L chia đều vào
 * Chi phí G&A từng tháng (prepaid-model.ts prepaidSlices, đọc bằng pnl-prepaid-queries.ts). Bỏ qua cờ «Không ghi P&L» và Ghi P&L của
 * Sub-category (TK 242 = Không — lý do khoản trả trước trước đây không lên P&L); tiền gửi / đầu tư 1281 vẫn loại. Không xét ngày chi — lọc
 * theo tháng phân bổ ở phía đọc.
 */
export const PREPAID_EXPENSE_WHERE: Prisma.FinExpenseWhereInput = {
  prepaidMonths: { gt: 0 },
  prepaidStartMonth: { not: null },
  AND: [NON_INVESTMENT_EXPENSE_WHERE],
};

/** Gộp điều kiện (bỏ null) bằng AND — không spread để không ghi đè khoá của nhau. */
export function andWhere<T extends object>(...parts: (T | null | undefined)[]): T {
  const list = parts.filter((p): p is T => !!p && Object.keys(p).length > 0);
  if (list.length === 0) return {} as T;
  if (list.length === 1) return list[0];
  return { AND: list } as T;
}
