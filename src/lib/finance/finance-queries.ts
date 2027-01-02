import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { humanUserWhere } from "@/lib/system-users";
import { vnDateOnly } from "@/lib/vn-time";
import { requireFinanceRecon, requireFinanceView } from "@/lib/finance/finance-access";
import {
  buildAging,
  contractFacts,
  invoiceFacts,
  legCountsAsReceived,
  summarizeAging,
  withVat,
  type AgingView,
  type ArApDetail,
  type ArKind,
  type InvoiceFacts,
  type LineStatus,
} from "@/lib/finance/finance-formulas";
import { amountWithFeesOf, buildSheet05, compareForBalance, moneyInOf, moneyOutOf, type Sheet05Match, type Sheet05Source } from "@/lib/finance/bank-sheet05-model";
import {
  buildSheet06A,
  buildSheet06B,
  isDocType,
  MATCH_STATUS,
  RECON_OPENING_MONTH,
  type MatchRow,
  type MatchSource,
  type MonthRow,
} from "@/lib/finance/bank-sheet06-model";
import { bankPeriodSummary, suggestionRange, suggestMatches, type BankPeriodSummary, type MatchCandidate, type MatchSuggestion } from "@/lib/finance/bank-tab-model";
import { andWhere, expenseScope, invoiceScope, payableExpenseWhere, revenueDateWhere, type ScopeFilter } from "@/lib/finance/finance-scope";
import { revenueDateOf } from "@/lib/finance/revenue-recognition";
import { bankMatchedOf, collectedDateOf } from "@/lib/finance/invoice-sheet03-model";
import { canApproveFinExpense } from "@/lib/finance/finance-access";
import { lastPaidDateOf, payablePartsOf } from "@/lib/finance/expense-payments";
import { expensePayableOf, expenseStatusCode, outstandingOf, pnlExpenseAmountOf, type ExpenseDrawerData } from "@/lib/finance/expense-tab-model";
import { allocationLines, buildDrawerHistory, type DrawerAllocation, type InvoiceDrawerData } from "@/lib/finance/revenue-tab-model";
import { DEFAULT_COST_CENTER_CODE, canHaveCeoGroup, ceoGroupOf, legReachesOgs, type RevenueType } from "@/lib/finance/finance-catalog";
import { PNL_EXPENSE_WHERE } from "@/lib/finance/finance-scope";
import { isInvestmentAccount, isPrepaidPlan } from "@/lib/finance/prepaid-model";
import { recentMonths } from "@/lib/finance/period-lock";
import { expenseInPnl } from "@/lib/finance/pnl-model";
import {
  FIN_MSG,
  legUnverified,
  ymd,
  type BankRow,
  type ContractRow,
  type ExpenseRow,
  type FinanceOptions,
  type FinanceViewer,
  type InvoiceRow,
  type LegRow,
  type PeriodRow,
  type SubCategoryRow,
  type VendorRow,
} from "@/lib/finance/finance-model";

// Loader Finance (OGS-69) — server-only, đọc DB rồi tính sẵn các ô tự tính (finance-formulas.ts). MỖI hàm export tự gọi
// requireFinanceView() trước khi đọc (trang gọi lại cũng rẻ — quyền cache theo request). Không phải server action (không lộ ra
// client / API / MCP).

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));

const legFactSelect = {
  route: true,
  amount: true,
  date: true,
  bankTransaction: { select: { direction: true } },
} satisfies Prisma.FinInvoiceLegSelect;

const invoiceFactSelect = {
  amountExVat: true,
  vatRate: true,
  dueDate: true,
  legs: { select: legFactSelect },
} satisfies Prisma.FinInvoiceSelect;

type InvoiceFactSource = Prisma.FinInvoiceGetPayload<{ select: typeof invoiceFactSelect }>;

function factsOfInvoice(inv: InvoiceFactSource, today: Date): InvoiceFacts {
  return invoiceFacts(
    {
      amountExVat: num(inv.amountExVat),
      vatRate: num(inv.vatRate),
      dueDate: inv.dueDate,
      legs: inv.legs.map((l) => ({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null })),
    },
    today,
  );
}

// ---------- Hợp đồng ----------

const contractInclude = {
  project: { select: { id: true, projectCode: true, name: true } },
  parentContract: { select: { code: true } },
  costCenter: { select: { code: true } },
  partnerVendor: { select: { name: true } },
  owner: { select: { name: true } },
  invoices: { select: invoiceFactSelect },
  // OGS-203: COGS của hợp đồng chỉ gồm khoản chi Ghi P&L (khoản chi cũ chưa phân loại vẫn tính).
  expenses: { where: PNL_EXPENSE_WHERE, select: { amountExVat: true, fxFeeAmount: true } },
  annexes: { select: { invoices: { select: invoiceFactSelect } } },
} satisfies Prisma.FinContractInclude;

type ContractSource = Prisma.FinContractGetPayload<{ include: typeof contractInclude }>;

function toContractRow(c: ContractSource, today: Date): ContractRow {
  // Outstanding / Days Overdue / Payment Status của hợp đồng gồm cả hóa đơn của các phụ lục.
  const invoices = [...c.invoices, ...c.annexes.flatMap((a) => a.invoices)].map((i) => factsOfInvoice(i, today));
  const facts = contractFacts({
    valueExVat: num(c.valueExVat),
    vatRate: num(c.vatRate),
    startDate: c.startDate,
    endDate: c.endDate,
    // OGS-432: chi phí P&L = trước VAT + phí ngoại tệ (khoản chi cũ không có phí → như trước).
    expenses: c.expenses.map((e) => ({ amountExVat: pnlExpenseAmountOf({ amountExVat: num(e.amountExVat), fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount) }) })),
    invoices,
  });
  return {
    id: c.id,
    code: c.code,
    kind: c.kind,
    parentId: c.parentContractId,
    parentCode: c.parentContract?.code ?? null,
    project: c.project ? { id: c.project.id, code: c.project.projectCode, name: c.project.name } : null,
    title: c.title,
    status: c.status,
    billingFrequency: c.billingFrequency,
    revenueRecognition: c.revenueRecognition,
    signedDate: ymd(c.signedDate),
    startDate: ymd(c.startDate),
    endDate: ymd(c.endDate),
    valueExVat: num(c.valueExVat),
    vatRate: num(c.vatRate),
    costCenterId: c.costCenterId,
    costCenterCode: c.costCenter.code,
    collectionRoute: c.collectionRoute,
    partnerVendorId: c.partnerVendorId,
    partnerVendorName: c.partnerVendor?.name ?? null,
    ownerId: c.ownerId,
    ownerName: c.owner?.name ?? null,
    docUrl: c.docUrl,
    note: c.note,
    months: facts.months,
    gross: facts.gross,
    cogs: facts.cogs,
    profit: facts.profit,
    cogsRatio: facts.cogsRatio,
    received: facts.received,
    outstanding: facts.outstanding,
    daysOverdue: facts.daysOverdue,
    paymentStatus: facts.status,
  };
}

export async function loadContractRows(where: Prisma.FinContractWhereInput = {}): Promise<ContractRow[]> {
  await requireFinanceView();
  const today = vnDateOnly();
  const rows = await db.finContract.findMany({ where, include: contractInclude, orderBy: [{ createdAt: "desc" }, { code: "desc" }] });
  return rows.map((c) => toContractRow(c, today));
}

// ---------- Hóa đơn + chặng thu ----------

// OGS-402: + Nhãn của dự án (cột Client/Brand của tab Doanh thu & Hóa đơn V4).
const invoiceProjectSelect = { id: true, projectCode: true, name: true, brand: { select: { name: true } } } satisfies Prisma.SpaceProjectSelect;

const invoiceInclude = {
  contract: { select: { code: true, title: true, project: { select: invoiceProjectSelect } } },
  customer: { select: { id: true, code: true, name: true } },
  project: { select: invoiceProjectSelect },
  legs: { select: legFactSelect },
} satisfies Prisma.FinInvoiceInclude;

type InvoiceSource = Prisma.FinInvoiceGetPayload<{ include: typeof invoiceInclude }>;

function toInvoiceRow(inv: InvoiceSource, today: Date): InvoiceRow {
  const f = factsOfInvoice(inv, today);
  // OGS-203: dự án lưu ở hóa đơn; hóa đơn cũ chưa lưu → dự án của hợp đồng.
  const project = inv.project ?? inv.contract?.project ?? null;
  const sheetLegs = inv.legs.map((l) => ({ route: l.route, date: ymd(l.date)!, bankDirection: l.bankTransaction?.direction ?? null }));
  return {
    id: inv.id,
    code: inv.code,
    contractId: inv.contractId,
    contractCode: inv.contract?.code ?? null,
    contractTitle: inv.contract?.title ?? null,
    sourceContractCode: inv.contractId ? null : inv.sourceContractCode,
    sourceProjectCode: project ? null : inv.sourceProjectCode,
    customerId: inv.customerId,
    customerName: inv.customer ? `${inv.customer.code ? `${inv.customer.code} · ` : ""}${inv.customer.name}` : null,
    customerCode: inv.customer?.code ?? null,
    customerOnlyName: inv.customer?.name ?? null,
    projectId: project?.id ?? null,
    projectCode: project?.projectCode ?? null,
    projectName: project?.name ?? null,
    brandName: project?.brand?.name ?? null,
    installment: inv.installment,
    servicePeriod: inv.servicePeriod,
    paymentMethod: inv.paymentMethod,
    invoiceNo: inv.invoiceNo,
    issueDate: ymd(inv.issueDate),
    dueDate: ymd(inv.dueDate),
    amountExVat: num(inv.amountExVat),
    vatRate: num(inv.vatRate),
    docUrl: inv.docUrl,
    note: inv.note,
    revenueType: inv.revenueType,
    gross: f.gross,
    received: f.received,
    outstanding: f.outstanding,
    daysOverdue: f.daysOverdue,
    paymentStatus: f.status,
    overReceived: f.overReceived,
    revenueRecognitionDate: ymd(inv.revenueRecognitionDate),
    dataSource: inv.dataSource,
    collectedDate: collectedDateOf(sheetLegs),
    bankMatched: bankMatchedOf(sheetLegs),
  };
}

export async function loadInvoiceRows(where: Prisma.FinInvoiceWhereInput = {}): Promise<InvoiceRow[]> {
  await requireFinanceView();
  const today = vnDateOnly();
  const rows = await db.finInvoice.findMany({ where, include: invoiceInclude, orderBy: [{ createdAt: "desc" }, { code: "desc" }] });
  return rows.map((i) => toInvoiceRow(i, today));
}

/**
 * Hóa đơn có ngày tính doanh thu trong [from, to] (YYYY-MM-DD, gồm 2 đầu) — ngày + tiền trước VAT + loại doanh thu. Dùng cho mục tiêu doanh
 * thu của Tổng quan CEO (OGS-78): cộng theo kỳ đo ở src/lib/ceo/goal-business-model.ts sumRevenue (chỉ cộng loại Doanh thu — OGS-182).
 * Tự kiểm finance.view như mọi loader. Hóa đơn hiện chưa có trạng thái hủy → lấy hết.
 * OGS-401 (D1): ngày tính doanh thu = ngày ghi nhận, trống thì ngày hóa đơn (revenueDateWhere / revenueDateOf) — trường `issueDate` trả về
 * mang ngày đó (giữ tên trường cho goal-business-model).
 */
export async function loadInvoiceRevenueRows(from: string, to: string): Promise<{ issueDate: string | null; amountExVat: number; revenueType: RevenueType }[]> {
  await requireFinanceView();
  const rows = await db.finInvoice.findMany({
    where: revenueDateWhere({ gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) }),
    select: { issueDate: true, revenueRecognitionDate: true, amountExVat: true, revenueType: true },
  });
  return rows.map((r) => ({
    issueDate: revenueDateOf({ revenueRecognitionDate: ymd(r.revenueRecognitionDate), issueDate: ymd(r.issueDate) }),
    amountExVat: num(r.amountExVat),
    revenueType: r.revenueType,
  }));
}

const legInclude = { bankTransaction: { select: { code: true, direction: true } } } satisfies Prisma.FinInvoiceLegInclude;
type LegSource = Prisma.FinInvoiceLegGetPayload<{ include: typeof legInclude }>;

function toLegRow(l: LegSource): LegRow {
  return {
    id: l.id,
    invoiceId: l.invoiceId,
    route: l.route,
    amount: num(l.amount),
    date: ymd(l.date)!,
    bankTransactionId: l.bankTransactionId,
    bankCode: l.bankTransaction?.code ?? null,
    docUrl: l.docUrl,
    note: l.note,
    counted: legCountsAsReceived({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null }),
    unverified: legUnverified(l),
  };
}

// ---------- Khoản chi ----------

const expenseInclude = {
  vendor: { select: { name: true, code: true } },
  costCenter: { select: { code: true, name: true } },
  contract: { select: { code: true, project: { select: { projectCode: true, name: true } } } },
  // OGS-432: Project_ID của khoản chi nhập từ sheet 04 FO (không qua hợp đồng).
  project: { select: { projectCode: true, name: true } },
  bankTransaction: { select: { code: true } },
  category: { select: { name: true } },
  subCategory: { select: { name: true, accountCode: true, inPnl: true } },
  // OGS-403: người tạo / duyệt + đợt chi chưa xoá (Đã thanh toán, Bank match).
  createdBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  payments: { where: { deletedAt: null }, select: { amount: true, paidDate: true, bankTxn: { select: { code: true } } }, orderBy: { paidDate: "asc" } },
} satisfies Prisma.FinExpenseInclude;

function toExpenseRow(e: Prisma.FinExpenseGetPayload<{ include: typeof expenseInclude }>, today: string): ExpenseRow {
  const amountExVat = num(e.amountExVat);
  const vat = num(e.vatRate);
  const gross = withVat(amountExVat, vat);
  const pitWithheld = e.pitWithheld == null ? null : num(e.pitWithheld);
  const fxFeeAmount = e.fxFeeAmount == null ? null : num(e.fxFeeAmount);
  const payable = expensePayableOf({ amountExVat, vatRate: vat, pitWithheld, fxFeeAmount });
  const paid = e.payments.reduce((sum, p) => sum + num(p.amount), 0);
  const approvalStatus = e.approvalStatus;
  const project = e.contract?.project ?? e.project ?? null;
  return {
    id: e.id,
    code: e.code,
    date: ymd(e.date)!,
    vendorId: e.vendorId,
    vendorName: e.vendor?.name ?? null,
    costCenterId: e.costCenterId,
    costCenterCode: e.costCenter?.code ?? null,
    contractId: e.contractId,
    contractCode: e.contract?.code ?? null,
    projectCode: project ? (project.projectCode ?? project.name) : null,
    description: e.description,
    amountExVat,
    vatRate: vat,
    gross,
    bankTransactionId: e.bankTransactionId,
    bankCode: e.bankTransaction?.code ?? null,
    docUrl: e.docUrl,
    dueDate: ymd(e.dueDate),
    categoryId: e.categoryId,
    categoryName: e.category?.name ?? null,
    subCategoryId: e.subCategoryId,
    subCategoryName: e.subCategory?.name ?? null,
    accountCode: e.subCategory?.accountCode ?? null,
    // OGS-446: cùng luật PNL_EXPENSE_WHERE (kể cả tiền gửi / đầu tư TK 1281 → không vào P&L). OGS-448: khoản trả trước có lịch phân bổ →
    // lên P&L (phân bổ vào G&A từng tháng — PREPAID_EXPENSE_WHERE), trừ tiền gửi 1281.
    inPnl: isPrepaidPlan({ months: e.prepaidMonths, startMonth: e.prepaidStartMonth })
      ? !isInvestmentAccount(e.accountOverride, e.subCategory?.accountCode)
      : expenseInPnl({ excludeFromPnl: e.excludeFromPnl, accountOverride: e.accountOverride, subCategory: e.subCategory }),
    pitRate: e.pitRate,
    pitAmount: num(e.pitAmount),
    vendorCode: e.vendor?.code ?? null,
    costCenterName: e.costCenter?.name ?? null,
    projectName: project?.name ?? null,
    approvalStatus,
    approvedByName: e.approvedBy?.name ?? null,
    approvedAt: e.approvedAt ? e.approvedAt.toISOString() : null,
    rejectReason: e.rejectReason,
    createdByName: e.createdBy?.name ?? null,
    paid,
    outstanding: outstandingOf({ gross: payable, paid }),
    lastPaidDate: lastPaidDateOf(e.payments),
    paymentBanks: [...new Set(e.payments.map((p) => p.bankTxn?.code).filter((c): c is string => !!c))],
    status: expenseStatusCode({ approvalStatus, gross: payable, paid, dueDate: ymd(e.dueDate) }, today),
    payable,
    pitWithheld,
    fxFeePct: e.fxFeePct == null ? null : num(e.fxFeePct),
    fxFeeAmount,
    accountOverride: e.accountOverride,
    excludeFromPnl: e.excludeFromPnl,
    foApprovalStatus: e.foApprovalStatus,
    dataSource: e.dataSource,
    invoiceFileName: e.invoiceFileName,
    prepaidMonths: e.prepaidMonths,
    prepaidStartMonth: e.prepaidStartMonth,
  };
}

export async function loadExpenseRows(where: Prisma.FinExpenseWhereInput = {}): Promise<ExpenseRow[]> {
  await requireFinanceView();
  const today = ymd(vnDateOnly())!;
  const rows = await db.finExpense.findMany({ where, include: expenseInclude, orderBy: [{ date: "desc" }, { code: "desc" }] });
  return rows.map((e) => toExpenseRow(e, today));
}

/**
 * OGS-403 — drawer chi tiết khoản chi (tab Chi phí & Thanh toán V4): dòng khoản chi (37 cột FO) + mọi đợt chi chưa xoá (ngày, số tiền, ghi
 * chú, BNK, MAT) + lịch sử duyệt (mới nhất trước) + quyền của người xem (nút Thêm / Xoá đợt chi, Duyệt / Từ chối, Gửi lại). Chỉ đọc; kiểm
 * finance.view TRƯỚC khi đọc.
 */
export async function loadExpenseDrawer(id: string): Promise<ExpenseDrawerData<ExpenseRow>> {
  const { session, viewer } = await requireFinanceView();
  const today = ymd(vnDateOnly())!;
  const [e, payments, logs, approve] = await Promise.all([
    db.finExpense.findUnique({ where: { id }, include: expenseInclude }),
    db.finExpensePayment.findMany({
      where: { expenseId: id, deletedAt: null },
      select: {
        id: true,
        amount: true,
        paidDate: true,
        note: true,
        createdAt: true,
        bankTxn: { select: { id: true, code: true } },
        bankMatch: { select: { code: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: [{ paidDate: "asc" }, { createdAt: "asc" }],
    }),
    db.finExpenseApprovalLog.findMany({
      where: { expenseId: id },
      select: { id: true, action: true, at: true, note: true, byUser: { select: { name: true } } },
      orderBy: { at: "desc" },
      take: 200,
    }),
    canApproveFinExpense(session.user.id),
  ]);
  if (!e) throw new ActionError(FIN_MSG.notFound);
  return {
    expense: toExpenseRow(e, today),
    payments: payments.map((p) => ({
      id: p.id,
      amount: num(p.amount),
      paidDate: ymd(p.paidDate)!,
      note: p.note,
      bankId: p.bankTxn?.id ?? null,
      bankCode: p.bankTxn?.code ?? null,
      matchCode: p.bankMatch?.code ?? null,
      createdByName: p.createdBy?.name ?? null,
      createdAt: p.createdAt.toISOString(),
    })),
    logs: logs.map((l) => ({ id: l.id, action: l.action, byName: l.byUser?.name ?? null, at: l.at.toISOString(), note: l.note })),
    can: { pay: viewer.canManage, approve, edit: viewer.canManage },
  };
}

// ---------- Giao dịch NH — sheet 05 (OGS-250) ----------

const bankSelect = {
  id: true,
  code: true,
  date: true,
  direction: true,
  amount: true,
  account: true,
  counterparty: true,
  content: true,
  reference: true,
  txnTime: true,
  counterBank: true,
  counterAccount: true,
  fee: true,
  feeVat: true,
  statementBalance: true,
  cashflowCategory: true,
  reviewFlag: true,
  note: true,
  sourceFile: true,
  legs: { select: { amount: true } },
  _count: { select: { legs: true, expenses: true, matches: true } },
} satisfies Prisma.FinBankTransactionSelect;

type BankRecord = Prisma.FinBankTransactionGetPayload<{ select: typeof bankSelect }>;

const numOrNull = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));

function toSheet05Source(b: BankRecord): Sheet05Source {
  return {
    id: b.id,
    code: b.code,
    date: ymd(b.date)!,
    txnTime: b.txnTime,
    account: b.account,
    reference: b.reference,
    counterBank: b.counterBank,
    counterAccount: b.counterAccount,
    counterparty: b.counterparty,
    content: b.content,
    direction: b.direction,
    amount: num(b.amount),
    fee: numOrNull(b.fee),
    feeVat: numOrNull(b.feeVat),
    statementBalance: numOrNull(b.statementBalance),
    cashflowCategory: b.cashflowCategory,
    reviewFlag: b.reviewFlag,
    note: b.note,
    sourceFile: b.sourceFile,
  };
}

/** Opening (sao kê) tháng 2026-01 ở bảng B — điểm bắt đầu Running Balance (tính lại). Chưa nhập → null. */
async function loadOpeningBalance(): Promise<number | null> {
  const row = await db.finBankMonthStatement.findUnique({ where: { month: RECON_OPENING_MONTH }, select: { opening: true } });
  return numOrNull(row?.opening);
}

/** Dòng khớp theo giao dịch (Số đã khớp / Chứng từ khớp của sheet 05), theo mã MAT. Doc_ID của INV / EXP đọc theo bản ghi. */
async function loadMatchesByBank(): Promise<Map<string, Sheet05Match[]>> {
  const rows = await db.finBankMatch.findMany({
    select: { bankTransactionId: true, amount: true, docCode: true, invoice: { select: { code: true } }, expense: { select: { code: true } } },
    orderBy: { code: "asc" },
  });
  const m = new Map<string, Sheet05Match[]>();
  for (const r of rows) {
    const list = m.get(r.bankTransactionId) ?? [];
    list.push({ amount: num(r.amount), docCode: r.invoice?.code ?? r.expense?.code ?? r.docCode });
    m.set(r.bankTransactionId, list);
  }
  return m;
}

/**
 * Giao dịch NH với đủ 25 cột sheet 05. Tính trên MỌI giao dịch (Running Balance cần toàn bộ lịch sử) rồi mới lọc theo `range`
 * (Transaction Date, gồm 2 đầu). Thứ tự = thứ tự tính số dư (ngày → thời gian lệnh → mã).
 */
export async function loadBankRows(range?: { from: string; to: string }): Promise<BankRow[]> {
  await requireFinanceView();
  const [txns, matches, opening] = await Promise.all([
    db.finBankTransaction.findMany({ select: bankSelect }),
    loadMatchesByBank(),
    loadOpeningBalance(),
  ]);
  const sources = txns.map(toSheet05Source);
  const sheets = buildSheet05(sources, opening, matches);
  const byId = new Map(txns.map((b) => [b.id, b]));
  return sources
    .filter((s) => !range || (s.date >= range.from && s.date <= range.to))
    .sort(compareForBalance)
    .map((s) => {
      const b = byId.get(s.id)!;
      return {
        ...s,
        sheet: sheets.get(s.id)!,
        legAmount: b.legs.reduce((sum, l) => sum + num(l.amount), 0),
        linkCount: b._count.legs + b._count.expenses + b._count.matches,
      };
    });
}

// ---------- Đối soát ngân hàng — sheet 06 (OGS-250) ----------

export interface ReconOption {
  value: string;
  label: string;
  /** OGS-451: chữ tìm thêm ngoài nhãn (ô chọn tìm cả ở đây) — số tiền viết liền không dấu chấm, nội dung, tên nhà cung cấp / khách. */
  keywords?: string;
}

/** Lựa chọn của form thêm dòng khớp (chỉ nạp khi người xem có finance.manage). Doc_ID: value = mã hóa đơn / khoản chi. */
export interface ReconOptions {
  banks: (ReconOption & { amount: number })[];
  invoices: ReconOption[];
  /** OGS-451: `remaining` = Còn phải trả của khoản chi (Tổng phải trả − max(Σ đợt chi, Σ dòng khớp)) — form hạ số điền sẵn xuống số này. */
  expenses: (ReconOption & { remaining: number })[];
}

export interface ReconciliationView {
  /** Bảng A — theo mã MAT. */
  matches: MatchRow[];
  /** Bảng B — tháng cũ trước. */
  months: MonthRow[];
  options: ReconOptions | null;
}

const vndText = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
const dmy = (d: Date | null) => {
  const v = ymd(d);
  return v ? v.split("-").reverse().join("/") : "";
};

async function loadReconOptions(): Promise<ReconOptions> {
  const [banks, invoices, expenses] = await Promise.all([
    db.finBankTransaction.findMany({
      select: { id: true, code: true, date: true, direction: true, amount: true, counterparty: true },
      orderBy: [{ date: "desc" }, { code: "desc" }],
      take: 3000,
    }),
    db.finInvoice.findMany({ select: { code: true, issueDate: true, amountExVat: true, vatRate: true, customer: { select: { name: true } } }, orderBy: { code: "desc" }, take: 3000 }),
    db.finExpense.findMany({
      select: {
        code: true,
        date: true,
        amountExVat: true,
        vatRate: true,
        pitWithheld: true,
        fxFeeAmount: true,
        description: true,
        vendor: { select: { code: true, name: true } },
        bankMatches: { select: { amount: true } },
        payments: { where: { deletedAt: null }, select: { amount: true } },
      },
      orderBy: { code: "desc" },
      take: 3000,
    }),
  ]);
  const sum = (rows: { amount: Prisma.Decimal }[]) => rows.reduce((s, r) => s + num(r.amount), 0);
  const words = (...parts: (string | number | null | undefined)[]) => parts.filter((p) => p !== null && p !== undefined && p !== "").join(" ");
  return {
    banks: banks.map((b) => ({
      value: b.id,
      amount: num(b.amount),
      label: [b.code, dmy(b.date), `${b.direction === "IN" ? "+" : "−"}${vndText(num(b.amount))}`, b.counterparty].filter(Boolean).join(" · "),
    })),
    invoices: invoices.map((i) => {
      const gross = withVat(num(i.amountExVat), num(i.vatRate));
      return {
        value: i.code,
        label: [i.code, dmy(i.issueDate), vndText(gross), i.customer?.name].filter(Boolean).join(" · "),
        keywords: words(gross, num(i.amountExVat), vndText(num(i.amountExVat))),
      };
    }),
    // OGS-451: ô chọn khoản chi tìm được theo mã EXP, nhà cung cấp (tên / mã), nội dung, số tiền (Tổng phải trả, trước VAT, Còn phải trả —
    // gõ có hoặc không có dấu chấm nghìn).
    expenses: expenses.map((e) => {
      const payable = expensePayableOf(payablePartsOf(e));
      const remaining = Math.max(0, payable - Math.max(sum(e.payments), sum(e.bankMatches)));
      return {
        value: e.code,
        remaining,
        label: [e.code, dmy(e.date), vndText(payable), e.vendor?.name ?? (e.description.trim() || null)].filter(Boolean).join(" · "),
        keywords: words(payable, num(e.amountExVat), vndText(num(e.amountExVat)), remaining, vndText(remaining), e.vendor?.code, e.vendor?.name, e.description.trim()),
      };
    }),
  };
}

/**
 * Tab Đối soát ngân hàng: bảng A (mọi dòng khớp) + bảng B (mỗi tháng có giao dịch / đã nhập sao kê). Không bộ lọc trên màn (spec mục 7);
 * API v1 truyền `filter` (Ngày NH trong From–To + Line Status) — lọc SAU khi tính (Tổng đã khớp cho chứng từ tính trên toàn bộ dòng).
 * Quyền: finance.recon.view (requireFinanceRecon) — kiểm TRƯỚC khi đọc.
 */
export async function loadReconciliation(opts: { withOptions: boolean; filter?: { from: string; to: string; status: LineStatus | null } }): Promise<ReconciliationView> {
  await requireFinanceRecon();
  const [matches, months, options] = await Promise.all([
    db.finBankMatch.findMany({
      select: {
        id: true,
        code: true,
        docType: true,
        docCode: true,
        amount: true,
        source: true,
        note: true,
        legacyRef: true,
        bankTransaction: { select: { id: true, code: true, date: true } },
        invoice: { select: { id: true, code: true, issueDate: true, amountExVat: true, vatRate: true } },
        expense: { select: { id: true, code: true, date: true, amountExVat: true, vatRate: true, pitWithheld: true, fxFeeAmount: true } },
      },
      orderBy: { code: "asc" },
    }),
    buildMonthRows(),
    opts.withOptions ? loadReconOptions() : Promise.resolve(null),
  ]);
  const sources: MatchSource[] = matches.map((m) => {
    const docType = isDocType(m.docType) ? m.docType : "OTH";
    const inv = docType === "INV" ? m.invoice : null;
    const exp = docType === "EXP" ? m.expense : null;
    return {
      id: m.id,
      code: m.code,
      bankId: m.bankTransaction.id,
      bankCode: m.bankTransaction.code,
      bankDate: ymd(m.bankTransaction.date)!,
      docType,
      docCode: inv?.code ?? exp?.code ?? m.docCode,
      docRecordId: inv?.id ?? exp?.id ?? null,
      docDate: inv ? ymd(inv.issueDate) : exp ? ymd(exp.date) : null,
      // OGS-432: EXP cần khớp = Tổng phải trả (gồm VAT − thuế TNCN + phí ngoại tệ), như Còn phải trả của tab Chi phí.
      docNeed: inv ? withVat(num(inv.amountExVat), num(inv.vatRate)) : exp ? expensePayableOf(payablePartsOf(exp)) : null,
      amount: num(m.amount),
      source: m.source,
      note: m.note,
      legacy: !!m.legacyRef,
    };
  });
  let rows = buildSheet06A(sources);
  const f = opts.filter;
  if (f) {
    const statusText = f.status === "MATCHED" ? MATCH_STATUS.MATCHED : f.status === "UNMATCHED" ? MATCH_STATUS.UNMATCHED : null;
    rows = rows.filter((r) => r.bankDate >= f.from && r.bankDate <= f.to && (!statusText || r.lineStatus === statusText));
  }
  return { matches: rows, months, options };
}

/**
 * Bảng B sheet 06 (mọi tháng): 4 số sao kê đã nhập (từ file FO qua "Nhập từ Sheet" hoặc sửa trên dòng) + tổng sheet 05 theo tháng, mọi tài
 * khoản gộp. MỘT nguồn cho tab Đối soát, 4 KPI của tab Ngân hàng & Đối soát (OGS-404) và CEO Command Center (OGS-401). Không tự kiểm quyền —
 * hàm gọi kiểm.
 */
async function buildMonthRows(): Promise<MonthRow[]> {
  const [statements, txns] = await Promise.all([
    db.finBankMonthStatement.findMany({ select: { month: true, opening: true, totalCredit: true, totalDebit: true, closing: true } }),
    db.finBankTransaction.findMany({ select: { date: true, direction: true, amount: true, fee: true, feeVat: true } }),
  ]);
  return buildSheet06B(
    statements.map((s) => ({ month: s.month, opening: numOrNull(s.opening), totalCredit: numOrNull(s.totalCredit), totalDebit: numOrNull(s.totalDebit), closing: numOrNull(s.closing) })),
    txns.map((t) => {
      const amount = num(t.amount);
      return { date: ymd(t.date)!, moneyIn: moneyInOf({ direction: t.direction, amount }), moneyOut: moneyOutOf({ direction: t.direction, amount }), fee: num(t.fee), feeVat: num(t.feeVat) };
    }),
  );
}

/** OGS-404: Bảng B cho 4 KPI tab Ngân hàng & Đối soát — ai xem được /finance (finance.view) đều thấy số tổng theo kỳ. */
export async function loadBankMonthRows(): Promise<MonthRow[]> {
  await requireFinanceView();
  return buildMonthRows();
}

/**
 * OGS-404: 4 KPI ngân hàng của 1 kỳ "YYYY-MM" — Đầu kỳ = Opening (sao kê) của tháng từ file FO (không cộng dồn), Cuối kỳ = Đầu + Vào − Ra
 * (Ra gồm phí + VAT phí), Chênh lệch = Cuối kỳ − Closing sao kê. CEO Command Center (OGS-401) gọi hàm này để ra cùng số với /finance.
 */
export async function loadBankPeriodSummary(month: string): Promise<BankPeriodSummary> {
  return bankPeriodSummary(await loadBankMonthRows(), month);
}

/**
 * OGS-404: gợi ý khớp cho 1 giao dịch (drawer "Kiểm tra" ở sub-tab Đối soát) — hóa đơn (chiều Vào) / khoản chi (chiều Ra) cùng số tiền,
 * ngày lệch ≤ 7 (bank-tab-model.ts suggestMatches). OGS-451: chiều Ra so cả Money Out lẫn Money Out + Phí + VAT phí. CHỈ đọc, không tạo dòng khớp. Quyền finance.recon.view — kiểm TRƯỚC khi đọc.
 */
export async function loadBankMatchSuggestions(bankId: string): Promise<MatchSuggestion[]> {
  await requireFinanceRecon();
  const bank = await db.finBankTransaction.findUnique({
    where: { id: bankId },
    select: {
      date: true,
      direction: true,
      amount: true,
      fee: true,
      feeVat: true,
      matches: { select: { amount: true, docCode: true, invoice: { select: { code: true } }, expense: { select: { code: true } } } },
    },
  });
  if (!bank) throw new ActionError(FIN_MSG.notFound);
  const date = ymd(bank.date)!;
  const range = suggestionRange(date);
  const between = { gte: new Date(`${range.from}T00:00:00.000Z`), lte: new Date(`${range.to}T00:00:00.000Z`) };
  const matchedSum = (rows: { amount: Prisma.Decimal }[]) => rows.reduce((sum, m) => sum + num(m.amount), 0);
  let docs: MatchCandidate[];
  if (bank.direction === "IN") {
    const invoices = await db.finInvoice.findMany({
      where: { issueDate: between },
      select: { code: true, issueDate: true, amountExVat: true, vatRate: true, customer: { select: { name: true } }, bankMatches: { select: { amount: true } } },
      take: 500,
    });
    docs = invoices.map((i) => ({
      docType: "INV",
      code: i.code,
      date: ymd(i.issueDate),
      gross: withVat(num(i.amountExVat), num(i.vatRate)),
      matched: matchedSum(i.bankMatches),
      name: i.customer?.name ?? null,
    }));
  } else {
    const expenses = await db.finExpense.findMany({
      where: { date: between },
      select: {
        code: true,
        date: true,
        amountExVat: true,
        vatRate: true,
        pitWithheld: true,
        fxFeeAmount: true,
        description: true,
        vendor: { select: { name: true } },
        bankMatches: { select: { amount: true } },
        payments: { where: { deletedAt: null }, select: { amount: true } },
      },
      take: 500,
    });
    docs = expenses.map((e) => ({
      docType: "EXP",
      code: e.code,
      date: ymd(e.date),
      gross: expensePayableOf(payablePartsOf(e)),
      // OGS-451: còn cần khớp không vượt Còn phải trả (Tổng phải trả − Σ đợt chi) — đợt chi có thể đến từ sheet 04 / drawer, không qua BNK.
      matched: Math.max(matchedSum(e.bankMatches), matchedSum(e.payments)),
      name: e.vendor?.name ?? (e.description.trim() || null),
    }));
  }
  return suggestMatches(
    {
      date,
      direction: bank.direction,
      amount: num(bank.amount),
      // OGS-451: mức thứ 2 = Money Out + Phí + VAT phí (giao dịch thẻ).
      amountWithFees: amountWithFeesOf({ direction: bank.direction, amount: num(bank.amount), fee: numOrNull(bank.fee), feeVat: numOrNull(bank.feeVat) }),
      allocated: matchedSum(bank.matches),
      linkedDocCodes: bank.matches.map((m) => m.invoice?.code ?? m.expense?.code ?? m.docCode),
    },
    docs,
  );
}

// ---------- AR & AP Tracker — tuổi nợ (OGS-202) ----------

export interface ArApView {
  /** Ngày báo cáo (tuổi nợ tính tại ngày này) "YYYY-MM-DD" — mặc định hôm nay (giờ VN). */
  asOf: string;
  /** Phải thu: hóa đơn còn nợ > 0, theo Hạn thanh toán của hóa đơn. OGS-405: gồm cả thương mại lẫn khác (Tổng quan / CEO dùng số này). */
  ar: AgingView;
  /** OGS-405: Phải thu thương mại (hóa đơn loại Dịch vụ) — cùng các dòng của `ar`, tách bảng. */
  arTrade: AgingView;
  /** OGS-405: Phải thu khác (Đặt cọc, Thu hộ 3388, Thu nhập tài chính, Thu nhập khác). arTrade.total + arOther.total = ar.total. */
  arOther: AgingView;
  /** Phải trả (OGS-403): khoản chi ĐÃ DUYỆT còn phải trả > 0 (gồm VAT − Σ đợt chi), theo Hạn thanh toán của khoản chi. */
  ap: AgingView;
}

/**
 * Tuổi nợ AR / AP tại ngày báo cáo (mặc định hôm nay, giờ VN), lọc Client / Brand như các tab khác (finance-scope.ts). Còn nợ của hóa đơn =
 * gồm VAT − Đã về OGS (invoiceFacts — cùng số với tab Revenue & Invoice). Quyền: finance.recon.view (requireFinanceRecon) — kiểm TRƯỚC khi đọc.
 * OGS-405: Tab 6 Phải thu & Phải trả truyền ô Ngày báo cáo (`asOf`).
 */
export async function loadArApAging(scope: ScopeFilter, asOf?: string): Promise<ArApView> {
  await requireFinanceRecon();
  return buildArApAging(scope, asOf);
}

const arapProjectSelect = { name: true, brand: { select: { name: true, pic: { select: { name: true } } } } } satisfies Prisma.SpaceProjectSelect;

/** "YYYY-MM-DD" có thật. */
function isYmdText(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Tên người phụ trách (người thật) — trống → null. */
const nameOf = (u: { name: string | null } | null | undefined): string | null => u?.name?.trim() || null;

/**
 * ĐÚNG phần tính của AR & AP Tracker, KHÔNG tự kiểm quyền — chỉ gọi sau khi nơi gọi đã kiểm quyền xem số tiền. OGS-340: tab Dòng tiền &
 * Công nợ của CEO (trang /ceo đã kiểm cổng CEO + finance.view) dùng hàm này để Phải thu / Quá hạn / tuổi nợ khớp từng đồng với Finance,
 * không viết luật thứ hai.
 * OGS-401: `asOf` ("YYYY-MM-DD", tuỳ chọn) — Tổng quan /finance xem kỳ cũ: công nợ dồn tới ngày cuối kỳ đó (hóa đơn có ngày hóa đơn ≤ asOf,
 * chỉ cộng chặng thu có ngày ≤ asOf; khoản chi đã duyệt có ngày ≤ asOf, đã trả = Σ đợt chi có Ngày chi ≤ asOf — payableExpenseWhere; quá hạn tính
 * theo asOf). Thiếu / hôm nay → tới hôm nay, ĐÚNG như tab Công nợ (cùng số ở kỳ hiện tại).
 * OGS-405 (Tab 6): ngày báo cáo trong tương lai → vẫn tính theo công thức: dữ liệu như hôm nay (mọi hóa đơn / đợt đang có), số ngày quá hạn /
 * khoảng / sắp đến hạn tính theo ngày đó. Mỗi dòng có thêm `detail` (Client / NCC, Nội dung, PIC, AR thương mại / khác, các đợt thu / chi)
 * cho bảng 8 cột + drawer; Còn nợ KHÔNG dựa vào Status (chỉ nghĩa vụ gồm VAT − Σ đợt đã trừ).
 */
export async function buildArApAging(scope: ScopeFilter, asOf?: string): Promise<ArApView> {
  const todayDate = vnDateOnly();
  const todayText = ymd(todayDate)!;
  const reportDay = asOf && isYmdText(asOf) ? asOf : todayText;
  const past = reportDay < todayText ? reportDay : null;
  const today = reportDay === todayText ? todayDate : new Date(`${reportDay}T00:00:00.000Z`);
  const [invoices, expenses] = await Promise.all([
    db.finInvoice.findMany({
      where: andWhere<Prisma.FinInvoiceWhereInput>(invoiceScope(scope), past ? { issueDate: { lte: today } } : null),
      select: {
        id: true,
        code: true,
        ...invoiceFactSelect,
        legs: { select: { ...legFactSelect, note: true, bankTransaction: { select: { direction: true, code: true } } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
        customerId: true,
        installment: true,
        servicePeriod: true,
        revenueType: true,
        contract: { select: { code: true, title: true, owner: { select: { name: true } }, project: { select: arapProjectSelect } } },
        project: { select: arapProjectSelect },
        customer: { select: { code: true, name: true } },
      },
    }),
    db.finExpense.findMany({
      // OGS-403: khoản chi ĐÃ DUYỆT; OGS-401: kỳ cũ → chỉ khoản có ngày chi ≤ asOf (payableExpenseWhere) và đợt chi có Ngày chi ≤ asOf.
      where: andWhere<Prisma.FinExpenseWhereInput>(past ? payableExpenseWhere(past) : { approvalStatus: "DA_DUYET" }, expenseScope(scope)),
      select: {
        id: true,
        code: true,
        dueDate: true,
        amountExVat: true,
        vatRate: true,
        pitWithheld: true,
        fxFeeAmount: true,
        description: true,
        vendorId: true,
        vendor: { select: { name: true } },
        createdBy: { select: { name: true } },
        // OGS-405: đọc mọi đợt chi (drawer hiện cả đợt sau ngày báo cáo); Đã trả chỉ cộng đợt có Ngày chi ≤ ngày báo cáo (kỳ cũ).
        payments: { where: { deletedAt: null }, select: { amount: true, paidDate: true, note: true, bankTxn: { select: { code: true } } }, orderBy: [{ paidDate: "asc" }, { createdAt: "asc" }] },
      },
    }),
  ]);
  const inReport = (d: Date) => !past || ymd(d)! <= past;
  const arItems = invoices.map((i) => {
    const facts = factsOfInvoice({ ...i, legs: i.legs.filter((l) => inReport(l.date)) }, today);
    const project = i.project ?? i.contract?.project ?? null;
    const counted = (l: (typeof i.legs)[number]) =>
      inReport(l.date) && legCountsAsReceived({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null });
    const detail: ArApDetail = {
      party: i.customer?.name ?? project?.brand?.name ?? null,
      partyId: i.customerId,
      content: [i.contract?.title ?? project?.name, i.installment, i.servicePeriod].filter(Boolean).join(" · ") || null,
      // PIC: người phụ trách Hợp đồng → PIC của Brand (dự án của hóa đơn / của hợp đồng) → "—".
      pic: nameOf(i.contract?.owner) ?? nameOf(project?.brand?.pic),
      // Spec mục 6: thương mại = hóa đơn loại Dịch vụ — so thẳng loại, không đi theo countsAsRevenue (luật doanh thu có thể đổi riêng).
      arKind: i.revenueType === "REVENUE" ? "TRADE" : "OTHER",
      revenueType: i.revenueType,
      gross: facts.gross,
      allocated: facts.received,
      allocations: i.legs
        .filter((l) => legReachesOgs(l.route))
        .map((l) => ({ date: ymd(l.date)!, amount: num(l.amount), bankCode: l.bankTransaction?.code ?? null, counted: counted(l), note: l.note })),
    };
    return {
      id: i.id,
      code: i.code,
      // OGS-203: hóa đơn có thể không gắn hợp đồng (chỉ có khách hàng) → nhãn theo khách hàng.
      label: i.contract
        ? `${i.contract.code} · ${i.contract.title}`
        : i.customer
          ? [i.customer.code, i.customer.name].filter(Boolean).join(" · ")
          : null,
      dueDate: i.dueDate,
      outstanding: facts.outstanding,
      detail,
    };
  });
  const ar = buildAging(arItems, today);
  const ap = buildAging(
    expenses.map((e) => {
      // OGS-432: Tổng phải trả gồm thuế TNCN khấu trừ + phí ngoại tệ (khoản chi cũ = gồm VAT như trước).
      const gross = expensePayableOf(payablePartsOf(e));
      const paid = e.payments.reduce((sum, p) => (inReport(p.paidDate) ? sum + num(p.amount) : sum), 0);
      const detail: ArApDetail = {
        party: e.vendor?.name ?? null,
        partyId: e.vendorId,
        content: e.description.trim() || null,
        pic: nameOf(e.createdBy),
        arKind: null,
        revenueType: null,
        gross,
        allocated: paid,
        allocations: e.payments.map((p) => ({ date: ymd(p.paidDate)!, amount: num(p.amount), bankCode: p.bankTxn?.code ?? null, counted: inReport(p.paidDate), note: p.note })),
      };
      return {
        id: e.id,
        code: e.code,
        label: [e.vendor?.name, e.description.trim()].filter(Boolean).join(" · ") || null,
        dueDate: e.dueDate,
        outstanding: outstandingOf({ gross, paid }),
        detail,
      };
    }),
    today,
  );
  // Cùng các dòng (cùng còn nợ / khoảng) của `ar`, chỉ tách theo loại hóa đơn.
  const ofKind = (kind: ArKind): AgingView => {
    const rows = ar.rows.filter((r) => r.detail?.arKind === kind);
    return { ...summarizeAging(rows), rows };
  };
  return { asOf: reportDay, ar, arTrade: ofKind("TRADE"), arOther: ofKind("OTHER"), ap };
}

// ---------- Nhà cung cấp ----------

export async function loadVendorRows(): Promise<VendorRow[]> {
  await requireFinanceView();
  const rows = await db.finVendor.findMany({ include: { _count: { select: { expenses: true } } }, orderBy: { code: "asc" } });
  return rows.map((v) => ({
    id: v.id,
    code: v.code,
    name: v.name,
    taxCode: v.taxCode,
    contactName: v.contactName,
    phone: v.phone,
    email: v.email,
    note: v.note,
    active: v.active,
    expenseCount: v._count.expenses,
  }));
}

/**
 * OGS-338: màn Expense → Sub-category — mọi Sub-category chi (theo thứ tự Category, rồi thứ tự / tên) kèm cột "Nhóm CEO" và số khoản chi
 * đang dùng. Người xem cần finance.view; sửa Nhóm CEO cần finance.manage (action setFinSubCategoryCeoGroup).
 */
export async function loadSubCategoryRows(): Promise<SubCategoryRow[]> {
  await requireFinanceView();
  const rows = await db.finExpenseSubCategory.findMany({
    select: {
      id: true,
      categoryId: true,
      name: true,
      accountCode: true,
      inPnl: true,
      active: true,
      ceoGroup: true,
      category: { select: { name: true, sortOrder: true } },
      _count: { select: { expenses: true } },
    },
    orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    categoryId: r.categoryId,
    categoryName: r.category.name,
    name: r.name,
    accountCode: r.accountCode,
    inPnl: r.inPnl,
    active: r.active,
    ceoGroup: ceoGroupOf(r.ceoGroup),
    payroll: canHaveCeoGroup(r.categoryId),
    expenseCount: r._count.expenses,
  }));
}

// ---------- Khóa kỳ ----------

export async function loadPeriodRows(now: Date = new Date()): Promise<PeriodRow[]> {
  await requireFinanceView();
  const months = recentMonths(now, 12);
  const locks = await db.finPeriodLock.findMany({ where: { month: { in: months } }, include: { lockedBy: { select: { name: true } } } });
  const byMonth = new Map(locks.map((l) => [l.month, l]));
  return months.map((month) => {
    const l = byMonth.get(month);
    return { month, locked: !!l, lockedAt: l ? l.lockedAt.toISOString() : null, lockedByName: l?.lockedBy?.name ?? null };
  });
}

// ---------- Lựa chọn cho form ----------

export async function loadFinanceOptions(): Promise<FinanceOptions> {
  await requireFinanceView();
  const [projects, costCenters, vendors, contracts, users, banks, customers, categories, subCategories] = await Promise.all([
    db.spaceProject.findMany({ select: { id: true, projectCode: true, name: true, space: { select: { name: true } } }, orderBy: { name: "asc" }, take: 2000 }),
    db.finCostCenter.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    db.finVendor.findMany({ select: { id: true, code: true, name: true, active: true }, orderBy: { code: "asc" } }),
    db.finContract.findMany({ select: { id: true, code: true, title: true, kind: true, projectId: true, vatRate: true }, orderBy: { code: "asc" } }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.finBankTransaction.findMany({
      select: { id: true, code: true, date: true, direction: true, amount: true, counterparty: true, legs: { select: { amount: true } } },
      orderBy: [{ date: "desc" }, { code: "desc" }],
      take: 1000,
    }),
    // OGS-203: Khách hàng của form Nhập Thu (mọi khách CRM).
    db.crmCustomer.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: "asc" }, take: 5000 }),
    db.finExpenseCategory.findMany({ select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
    db.finExpenseSubCategory.findMany({
      select: { id: true, categoryId: true, name: true, accountCode: true, inPnl: true, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  return {
    customers: customers.map((c) => ({ value: c.id, label: `${c.code ? `${c.code} · ` : ""}${c.name}` })),
    categories: categories.map((c) => ({ value: c.id, label: c.name })),
    subCategories: subCategories.map((c) => ({
      value: c.id,
      label: `${c.name} (${c.accountCode})`,
      categoryId: c.categoryId,
      accountCode: c.accountCode,
      inPnl: c.inPnl,
      active: c.active,
    })),
    projects: projects.map((p) => ({ value: p.id, label: `${p.projectCode ? `${p.projectCode} · ` : ""}${p.name} (${p.space.name})` })),
    costCenters: costCenters.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    vendors: vendors.map((v) => ({ value: v.id, label: `${v.code} · ${v.name}${v.active ? "" : " (ngừng dùng)"}` })),
    contracts: contracts.map((c) => ({ value: c.id, label: `${c.code} · ${c.title}`, kind: c.kind, projectId: c.projectId, vatRate: num(c.vatRate) })),
    users: users.map((u) => ({ value: u.id, label: u.name })),
    banks: banks.map((b) => ({
      value: b.id,
      label: `${b.code} · ${ymd(b.date)} · ${num(b.amount).toLocaleString("vi-VN")} đ${b.counterparty ? ` · ${b.counterparty}` : ""}`,
      direction: b.direction,
      amount: num(b.amount),
      legAmount: b.legs.reduce((s, l) => s + num(l.amount), 0),
    })),
    defaultCostCenterId: costCenters.find((c) => c.code === DEFAULT_COST_CENTER_CODE)?.id ?? costCenters[0]?.id ?? null,
  };
}

// ---------- Chi tiết ----------

export interface ContractDetail {
  contract: ContractRow;
  annexes: ContractRow[];
  invoices: InvoiceRow[];
  expenses: ExpenseRow[];
  viewer: FinanceViewer;
}

export async function loadContractDetail(id: string): Promise<ContractDetail> {
  const { viewer } = await requireFinanceView();
  const today = vnDateOnly();
  const c = await db.finContract.findUnique({ where: { id }, include: contractInclude });
  if (!c) throw new ActionError(FIN_MSG.notFound);
  const annexIds = (await db.finContract.findMany({ where: { parentContractId: id }, select: { id: true } })).map((a) => a.id);
  const [annexes, invoices, expenses] = await Promise.all([
    db.finContract.findMany({ where: { parentContractId: id }, include: contractInclude, orderBy: { code: "asc" } }),
    db.finInvoice.findMany({ where: { contractId: { in: [id, ...annexIds] } }, include: invoiceInclude, orderBy: [{ issueDate: "asc" }, { code: "asc" }] }),
    db.finExpense.findMany({ where: { contractId: id }, include: expenseInclude, orderBy: [{ date: "asc" }, { code: "asc" }] }),
  ]);
  return {
    contract: toContractRow(c, today),
    annexes: annexes.map((a) => toContractRow(a, today)),
    invoices: invoices.map((i) => toInvoiceRow(i, today)),
    expenses: expenses.map((e) => toExpenseRow(e, ymd(today)!)),
    viewer,
  };
}

export interface InvoiceDetail {
  invoice: InvoiceRow;
  legs: LegRow[];
  viewer: FinanceViewer;
}

export async function loadInvoiceDetail(id: string): Promise<InvoiceDetail> {
  const { viewer } = await requireFinanceView();
  const inv = await db.finInvoice.findUnique({ where: { id }, include: invoiceInclude });
  if (!inv) throw new ActionError(FIN_MSG.notFound);
  const legs = await db.finInvoiceLeg.findMany({ where: { invoiceId: id }, include: legInclude, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
  return { invoice: toInvoiceRow(inv, vnDateOnly()), legs: legs.map(toLegRow), viewer };
}

/**
 * OGS-402 — drawer chi tiết hóa đơn của tab Doanh thu & Hóa đơn: hóa đơn (đủ 27 cột FO tính từ InvoiceRow), các đợt thu kèm giao dịch NH,
 * phân bổ giao dịch NH ↔ chứng từ (1 giao dịch trả nhiều hóa đơn → liệt kê đủ), lịch sử có sẵn trong DB (G4). Chỉ đọc; tự kiểm finance.view.
 */
export async function loadInvoiceDrawer(id: string): Promise<InvoiceDrawerData<InvoiceRow>> {
  await requireFinanceView();
  const inv = await db.finInvoice.findUnique({ where: { id }, include: { ...invoiceInclude, createdBy: { select: { name: true } } } });
  if (!inv) throw new ActionError(FIN_MSG.notFound);
  const [legs, matches] = await Promise.all([
    db.finInvoiceLeg.findMany({
      where: { invoiceId: id },
      include: { bankTransaction: { select: { code: true, direction: true } }, createdBy: { select: { name: true } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
    db.finBankMatch.findMany({
      where: { invoiceId: id },
      select: { code: true, bankTransactionId: true, amount: true, createdAt: true, createdBy: { select: { name: true } } },
      orderBy: { code: "asc" },
    }),
  ]);
  const bankIds = [...new Set([...legs.map((l) => l.bankTransactionId), ...matches.map((m) => m.bankTransactionId)].filter((x): x is string => !!x))];
  const banks = bankIds.length
    ? await db.finBankTransaction.findMany({
        where: { id: { in: bankIds } },
        select: {
          id: true,
          code: true,
          date: true,
          amount: true,
          counterparty: true,
          matches: { select: { code: true, docType: true, docCode: true, amount: true, invoiceId: true }, orderBy: { code: "asc" } },
          legs: { select: { invoiceId: true, amount: true, invoice: { select: { code: true } } }, orderBy: { createdAt: "asc" } },
        },
        orderBy: [{ date: "asc" }, { code: "asc" }],
      })
    : [];
  const allocations: DrawerAllocation[] = banks.map((b) => {
    const lines = allocationLines(
      id,
      b.matches.map((m) => ({ code: m.code, docType: m.docType, docCode: m.docCode, amount: num(m.amount), invoiceId: m.invoiceId })),
      b.legs.map((l) => ({ invoiceId: l.invoiceId, invoiceCode: l.invoice.code, amount: num(l.amount) })),
    );
    return {
      bankId: b.id,
      bankCode: b.code,
      bankDate: ymd(b.date)!,
      bankAmount: num(b.amount),
      counterparty: b.counterparty,
      lines,
      allocated: lines.reduce((s, l) => s + l.amount, 0),
    };
  });
  const legRows = legs.map((l) => toLegRow(l));
  return {
    invoice: toInvoiceRow(inv, vnDateOnly()),
    legs: legRows.map((l) => ({
      id: l.id,
      route: l.route,
      amount: l.amount,
      date: l.date,
      counted: l.counted,
      unverified: l.unverified,
      bankId: l.bankTransactionId,
      bankCode: l.bankCode,
      docUrl: l.docUrl,
      note: l.note,
    })),
    allocations,
    history: buildDrawerHistory({
      createdAt: inv.createdAt.toISOString(),
      createdBy: inv.createdBy?.name ?? null,
      dataSource: inv.dataSource,
      updatedAt: inv.updatedAt.toISOString(),
      legs: legs.map((l) => ({ createdAt: l.createdAt.toISOString(), createdBy: l.createdBy?.name ?? null, amount: num(l.amount), bankCode: l.bankTransaction?.code ?? null })),
      matches: matches.map((m) => ({ createdAt: m.createdAt.toISOString(), createdBy: m.createdBy?.name ?? null, amount: num(m.amount), code: m.code })),
    }),
  };
}

// ---------- Dùng chung cho tab khách (customer-finance.ts) ----------

export { contractInclude, invoiceInclude, legInclude, toContractRow, toInvoiceRow, toLegRow };
