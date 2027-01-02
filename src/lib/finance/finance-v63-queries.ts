import "server-only";
import type { Prisma, WorkItemStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { requireFinanceView } from "@/lib/finance/finance-access";
import { buildArApAging, loadBankMonthRows, loadBankRows, loadContractRows, loadExpenseRows, loadInvoiceRows } from "@/lib/finance/finance-queries";
import { bankAccountsOf, bankPeriodOfRange, bankSummaryOfPeriod, filterBankRows, isBankReconStatus, type BankPeriodSummary } from "@/lib/finance/bank-tab-model";
import type { MonthRow } from "@/lib/finance/bank-sheet06-model";
import { contractStatusOfCode, invoiceStatusMatches, monthBounds, type FinanceFilters } from "@/lib/finance/finance-filter-model";
import {
  andWhere,
  contractScope,
  dbDay,
  expenseScope,
  invoiceDateWhere,
  invoiceScope,
  NON_INVESTMENT_EXPENSE_WHERE,
  PNL_EXPENSE_WHERE,
  recognitionDateWhere,
  revenueDateWhere,
  taskDeadlineWhere,
  workItemScope,
} from "@/lib/finance/finance-scope";
import { buildDashboard, dashboardAsOf, dashboardChartMonthsOf, dashboardRange, type DashboardView } from "@/lib/finance/finance-dashboard-model";
import { buildBankMonthRows } from "@/lib/finance/bank-balance-queries";
import { loadCapitalTxns, loadDepositFlowTxns, loadDepositValues } from "@/lib/finance/deposit-queries";
import { EMPTY_FILTERS } from "@/lib/finance/pnl-model";
import { loadPrepaidSlices } from "@/lib/finance/pnl-prepaid-queries";
import { prepaidPnlFact } from "@/lib/finance/prepaid-model";
import { vnDateOnly } from "@/lib/vn-time";
import { buildBudgetLines, expenseStatusMatches, pnlExpenseAmountOf, type ExpenseBudgetView } from "@/lib/finance/expense-tab-model";
import { monthsInRange } from "@/lib/finance/finance-export-model";
import { withVat } from "@/lib/finance/finance-formulas";
import { ymd, type BankRow, type ContractRow, type ExpenseRow, type InvoiceRow } from "@/lib/finance/finance-model";
import {
  bankMatchMatches,
  contractListDate,
  revenueStatusMatches,
  type BankMatchCode,
  type ContractListRow,
  type LegacyAnnexRow,
} from "@/lib/finance/revenue-tab-model";

// Đọc dữ liệu cho khung 9 tab /finance V6.3 (OGS-201) — server-only, KHÔNG "use server". Mỗi hàm export tự kiểm finance.view trước khi
// đọc (requireFinanceView — cache theo request). Bộ lọc chung: finance-filter-model.ts; Client / Brand qua dự án: finance-scope.ts.

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const dateRange = (f: Pick<FinanceFilters, "from" | "to">) => ({ gte: dbDay(f.from), lte: dbDay(f.to) });

// ---------- Lựa chọn Client / Brand ----------

export interface ScopeOptions {
  clients: { value: string; label: string }[];
  brands: { value: string; label: string }[];
}

/**
 * Client = khách gắn dự án có hợp đồng Finance, khách có phụ lục V6.3 hoặc khách của hóa đơn (OGS-203); Brand = nhãn có phụ lục V6.3 (Brand của dự án suy từ phụ lục).
 * "Không gắn" do giao diện thêm.
 */
export async function loadScopeOptions(): Promise<ScopeOptions> {
  await requireFinanceView();
  const [customers, brands] = await Promise.all([
    db.crmCustomer.findMany({
      // OGS-203: + khách lưu thẳng ở hóa đơn (hóa đơn "Không gắn" hợp đồng / dự án).
      where: { OR: [{ projectLinks: { some: { project: { finContracts: { some: {} } } } } }, { annexes: { some: {} } }, { finInvoices: { some: {} } }] },
      select: { id: true, code: true, name: true },
      orderBy: { name: "asc" },
      take: 2000,
    }),
    db.customerBrand.findMany({
      where: { annexes: { some: {} } },
      select: { id: true, name: true, customer: { select: { name: true } } },
      orderBy: { name: "asc" },
      take: 2000,
    }),
  ]);
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "vi");
  return {
    clients: customers.map((c) => ({ value: c.id, label: `${c.code ? `${c.code} · ` : ""}${c.name}` })).sort(byLabel),
    brands: brands.map((b) => ({ value: b.id, label: `${b.name} · ${b.customer.name}` })).sort(byLabel),
  };
}

// ---------- Dashboard ----------

/**
 * OGS-401 — tab Tổng quan V4 (cách tính: finance-dashboard-model.ts). Mọi số đọc từ đúng nguồn của tab khác, không công thức thứ hai:
 * Doanh thu / P&L nhanh = cùng điều kiện tab P&L (D1 — revenueDateWhere, PNL_EXPENSE_WHERE); Phải thu / Phải trả = buildArApAging (tab Công
 * nợ) dồn tới ngày cuối kỳ; Số dư NH / Thu – Chi thực tế / biểu đồ = Bảng B sheet 06 (bank-balance-queries.ts — dùng chung OGS-404).
 * Quyền: finance.view (như trước — thẻ Phải thu / Phải trả chỉ trả TỔNG, không trả dòng hóa đơn / khoản chi).
 */
export async function loadDashboardView(f: FinanceFilters): Promise<DashboardView> {
  await requireFinanceView();
  const today = ymd(vnDateOnly())!;
  const range = dashboardRange(f.from, f.to);
  // OGS-434: trọn 1 năm → biểu đồ 12 tháng của năm; còn lại 3 tháng kết thúc ở tháng cuối kỳ (như trước).
  const chart = dashboardChartMonthsOf(range);
  const periodDates = { gte: dbDay(range.from), lte: dbDay(range.to) };
  const chartFrom = chart[0] < range.fromMonth ? chart[0] : range.fromMonth;
  const [invoices, expenses, prepaid, docExpenses, bankRows, aging, bankTxns, depositTxns, deposits, capitalTxns] = await Promise.all([
    // Mọi loại hóa đơn có ngày D1 trong kỳ: Doanh thu (chỉ loại Doanh thu — buildPnlReport), cọc / thu hộ (callout), thiếu chứng từ.
    db.finInvoice.findMany({
      where: andWhere<Prisma.FinInvoiceWhereInput>(revenueDateWhere(periodDates), invoiceScope(f)),
      select: { issueDate: true, revenueRecognitionDate: true, amountExVat: true, vatRate: true, revenueType: true, docUrl: true },
    }),
    db.finExpense.findMany({
      // OGS-203: P&L chỉ gồm khoản chi Ghi P&L (khoản chi cũ chưa phân loại vẫn tính) — như tab P&L.
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: periodDates }, PNL_EXPENSE_WHERE, expenseScope(f)),
      select: { date: true, amountExVat: true, fxFeeAmount: true, contractId: true, categoryId: true, costCenter: { select: { code: true } } },
    }),
    // OGS-448: phân bổ chi phí trả trước — phần của các tháng trong kỳ vào Chi phí G&A (như tab P&L).
    loadPrepaidSlices(range.fromMonth, range.toMonth, expenseScope(f)),
    // Thiếu chứng từ: mọi khoản chi trong kỳ (kể cả không Ghi P&L).
    db.finExpense.findMany({
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: periodDates }, expenseScope(f)),
      select: { amountExVat: true, vatRate: true, docUrl: true },
    }),
    // Ngân hàng: KHÔNG theo Client / Brand (giao dịch NH không gắn dự án).
    buildBankMonthRows(chartFrom, range.toMonth),
    buildArApAging(f, dashboardAsOf(range, today)),
    db.finBankTransaction.findMany({ where: { date: periodDates }, select: { direction: true, amount: true, fee: true, feeVat: true, matches: { select: { amount: true } } } }),
    // OGS-449: tiền chuyển vào / tất toán tiền gửi (bỏ khỏi Thu / Chi thực tế, biểu đồ) + sổ Tiền gửi & CCTG (4 ô tại ngày cuối kỳ).
    loadDepositFlowTxns(`${chartFrom}-01`, range.to),
    loadDepositValues(),
    // OGS-449: góp vốn tới cuối kỳ (ô Vốn góp lũy kế; bỏ khỏi Thu thực tế).
    loadCapitalTxns(range.to),
  ]);
  return buildDashboard({
    from: f.from,
    to: f.to,
    today,
    scoped: !!(f.client || f.brand),
    pnlFilters: { ...EMPTY_FILTERS, client: f.client, brand: f.brand },
    invoices: invoices.map((i) => ({
      issueDate: ymd(i.issueDate),
      revenueRecognitionDate: ymd(i.revenueRecognitionDate),
      amountExVat: num(i.amountExVat),
      vatRate: num(i.vatRate),
      revenueType: i.revenueType,
      docUrl: i.docUrl,
    })),
    // OGS-432: chi phí P&L = trước VAT + phí ngoại tệ (khoản chi cũ không có phí → như trước).
    expenses: [
      ...expenses.map((e) => ({ date: ymd(e.date)!, amountExVat: pnlExpenseAmountOf({ amountExVat: num(e.amountExVat), fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount) }), hasContract: !!e.contractId, ccCode: e.costCenter?.code ?? null, categoryId: e.categoryId })),
      // Kỳ bắt đầu giữa tháng: phần phân bổ của tháng đầu vẫn tính (ngày đại diện = ngày đầu kỳ) — cùng số tab P&L theo tháng.
      ...prepaid.map((x) => ({ date: x.date < range.from ? range.from : x.date, ...prepaidPnlFact(x) })),
    ],
    docExpenses: docExpenses.map((e) => ({ amountExVat: num(e.amountExVat), vatRate: num(e.vatRate), docUrl: e.docUrl })),
    bankRows,
    ar: aging.ar,
    ap: aging.ap,
    bankTxns: bankTxns.map((t) => ({ direction: t.direction, amount: num(t.amount), matched: t.matches.reduce((s, m) => s + num(m.amount), 0), fees: num(t.fee) + num(t.feeVat) })),
    depositTxns,
    deposits,
    capitalTxns,
  });
}

// ---------- Tasks (việc FIN) ----------

export interface FinTaskRow {
  id: string;
  code: string | null;
  title: string;
  assigneeName: string | null;
  deadline: string | null;
  status: string;
  /** Màn chi tiết việc (cùng màn Công việc) — null khi việc không thuộc space. */
  href: string | null;
}

/** Số việc tối đa 1 lần hiện (phần còn lại báo "Còn N việc nữa"). */
export const FIN_TASK_LIMIT = 500;

/**
 * Việc thuộc Không gian Finance (work_item.area = FINANCE — OGS-171) — ĐÚNG bản ghi của màn Công việc, không sao chép. Chỉ việc người xem
 * đã được thấy ở màn Công việc (readableWorkItemWhere: thành viên space HR & FIN + Mức bảo mật). Lọc Status, hạn trong From–To,
 * Client / Brand của dự án gắn với việc.
 */
export async function loadFinTasks(session: AuthSession, f: FinanceFilters): Promise<{ rows: FinTaskRow[]; total: number }> {
  await requireFinanceView();
  const where = andWhere<Prisma.WorkItemWhereInput>(
    readableWorkItemWhere(session),
    { area: "FINANCE" },
    taskDeadlineWhere(f.from, f.to),
    f.status ? { status: f.status as WorkItemStatus } : null,
    workItemScope(f),
  );
  const [items, total] = await Promise.all([
    db.workItem.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        deadline: true,
        taskCode: true,
        taskNumber: true,
        spaceId: true,
        space: { select: { key: true } },
        assignee: { select: { name: true } },
      },
      // Việc chưa có hạn vẫn hiện (taskDeadlineWhere), xếp cuối.
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: FIN_TASK_LIMIT,
    }),
    db.workItem.count({ where }),
  ]);
  return {
    total,
    rows: items.map((w) => ({
      id: w.id,
      code: w.taskCode ?? null,
      title: w.title,
      assigneeName: w.assignee?.name ?? null,
      deadline: ymd(w.deadline),
      status: w.status,
      href: w.spaceId ? `/spaces/${w.spaceId}/work-items/${w.id}` : null,
    })),
  };
}

// ---------- Tab dùng lại màn cũ ----------

/**
 * Hóa đơn: ngày hóa đơn trong From–To (kể cả hóa đơn CHƯA có ngày — invoiceDateWhere) + Client / Brand; Status = Payment Status (tính
 * sẵn → lọc sau khi tính).
 */
export async function loadInvoiceRowsFor(f: FinanceFilters): Promise<InvoiceRow[]> {
  const rows = await loadInvoiceRows(andWhere<Prisma.FinInvoiceWhereInput>(invoiceDateWhere(f.from, f.to), invoiceScope(f)));
  return rows.filter((r) => invoiceStatusMatches(f.status, r.paymentStatus));
}

/**
 * OGS-402 — Hóa đơn của tab Doanh thu & Hóa đơn V4: kỳ theo ngày ghi nhận (thiếu thì ngày hóa đơn — recognitionDateWhere, G1) + Client /
 * Brand; Status = Payment Status (auto) sheet 03 (đúng cột Status của bảng — G3); `match` = lọc phụ Khớp NH / Chưa khớp. Dùng chung bảng,
 * 4 thẻ KPI và file Xuất Excel / CSV "Bảng đang xem" → cùng số.
 */
export async function loadRevenueInvoiceRows(f: FinanceFilters, match: BankMatchCode | null): Promise<InvoiceRow[]> {
  const rows = await loadInvoiceRows(andWhere<Prisma.FinInvoiceWhereInput>(recognitionDateWhere(f.from, f.to), invoiceScope(f)));
  return rows.filter((r) => revenueStatusMatches(f.status, r) && bankMatchMatches(match, r.bankMatched));
}

/** Client / Nhãn của dự án: khách gắn dự án (hoặc khách của phụ lục cấp ra dự án); Nhãn lưu ở dự án (hoặc nhãn của phụ lục). */
const projectScopeSelect = {
  projectCode: true,
  brand: { select: { name: true } },
  crmCustomerLinks: { select: { customer: { select: { name: true } } }, orderBy: { createdAt: "asc" }, take: 1 },
  annex: { select: { client: { select: { name: true } }, brand: { select: { name: true } } } },
  issuedAnnex: { select: { client: { select: { name: true } }, brand: { select: { name: true } } } },
} satisfies Prisma.SpaceProjectSelect;

type ProjectScopeSource = Prisma.SpaceProjectGetPayload<{ select: typeof projectScopeSelect }> | null;

function clientBrandOf(p: ProjectScopeSource): { clientName: string | null; brandName: string | null } {
  if (!p) return { clientName: null, brandName: null };
  const annex = p.annex ?? p.issuedAnnex;
  return { clientName: p.crmCustomerLinks[0]?.customer.name ?? annex?.client.name ?? null, brandName: p.brand?.name ?? annex?.brand.name ?? null };
}

/**
 * OGS-402 — sub-tab Hợp đồng: ĐÚNG bản ghi fin_contract (record Client Studio, cùng id — không tạo bản ghi), CHỈ hợp đồng chính (phụ lục
 * cũ loại "Phụ lục" chuyển sang sub-tab Phụ lục — G2). Lọc Client / Brand + Contract Status như trước.
 */
export async function loadContractListFor(f: FinanceFilters): Promise<ContractListRow[]> {
  await requireFinanceView();
  const status = f.status ? contractStatusOfCode(f.status) : null;
  const rows = await db.finContract.findMany({
    where: andWhere<Prisma.FinContractWhereInput>({ kind: "CONTRACT" }, contractScope(f), status ? { status } : null),
    select: { id: true, code: true, title: true, status: true, signedDate: true, startDate: true, createdAt: true, project: { select: projectScopeSelect } },
    orderBy: [{ createdAt: "desc" }, { code: "desc" }],
  });
  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    title: c.title,
    ...clientBrandOf(c.project),
    status: c.status,
    date: contractListDate({ signedDate: ymd(c.signedDate), startDate: ymd(c.startDate), createdAt: c.createdAt.toISOString() }),
    projectCode: c.project?.projectCode ?? null,
  }));
}

/**
 * OGS-402 (G2) — phụ lục cũ lưu chung bảng hợp đồng (fin_contract.kind = ANNEX) cho sub-tab Phụ lục: cùng id, mã hợp đồng cha theo liên
 * kết DB (không đoán theo khách / PRJ). Ô Trạng thái đang lọc theo trạng thái phụ lục V6.3 → phụ lục cũ (trạng thái hợp đồng) không khớp.
 */
export async function loadLegacyAnnexRowsFor(f: FinanceFilters): Promise<LegacyAnnexRow[]> {
  await requireFinanceView();
  if (f.status) return [];
  const rows = await db.finContract.findMany({
    where: andWhere<Prisma.FinContractWhereInput>({ kind: "ANNEX" }, contractScope(f)),
    select: { id: true, code: true, title: true, status: true, parentContractId: true, parentContract: { select: { code: true } }, project: { select: projectScopeSelect } },
    orderBy: [{ createdAt: "desc" }, { code: "desc" }],
  });
  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    title: c.title,
    ...clientBrandOf(c.project),
    status: c.status,
    parentId: c.parentContractId,
    parentCode: c.parentContract?.code ?? null,
  }));
}

/** Hợp đồng: Client / Brand + Contract Status (không lọc ngày). */
export async function loadContractRowsFor(f: FinanceFilters): Promise<ContractRow[]> {
  const status = f.status ? contractStatusOfCode(f.status) : null;
  return loadContractRows(andWhere<Prisma.FinContractWhereInput>(contractScope(f), status ? { status } : null));
}

/**
 * Khoản chi: ngày chi trong From–To + Client / Brand; OGS-403: Status = Status tự tính (Chờ duyệt / Từ chối / Đã thanh toán / Quá hạn /
 * Thanh toán một phần / Chưa thanh toán — expense-tab-model.ts) → lọc sau khi tính. Dùng chung bảng 12 cột, 4 thẻ KPI và file xuất.
 * `editId` (?edit= — link "Sửa khoản chi" từ tab P&L): luôn có dòng đó dù ngoài bộ lọc, để form sửa mở được.
 */
export async function loadExpenseRowsFor(f: FinanceFilters, editId: string | null): Promise<ExpenseRow[]> {
  const rows = (await loadExpenseRows(andWhere<Prisma.FinExpenseWhereInput>({ date: dateRange(f) }, expenseScope(f)))).filter((r) =>
    expenseStatusMatches(f.status, r.status),
  );
  if (!editId || rows.some((r) => r.id === editId)) return rows;
  return [...(await loadExpenseRows({ id: editId })), ...rows];
}

/**
 * OGS-403 — khối Budget dưới 4 thẻ KPI: mỗi Cost Center × tháng trong kỳ đang lọc có budget hoặc có thực chi. Thực chi = Σ Tổng phải trả
 * (gồm VAT) của khoản chi ĐÃ DUYỆT theo Cost Center + tháng của ngày chi (Accounting Period của FO, dồn tích), trừ tiền gửi / đầu tư TK 1281
 * (OGS-446). Budget là số cấp công ty →
 * không theo bộ lọc Client / Brand / Status.
 */
export async function loadExpenseBudget(f: FinanceFilters): Promise<ExpenseBudgetView> {
  await requireFinanceView();
  const periods = monthsInRange(f.from, f.to);
  const first = monthBounds(periods[0]).from;
  const last = monthBounds(periods[periods.length - 1]).to;
  const [centers, budgets, expenses] = await Promise.all([
    db.finCostCenter.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    db.finCostCenterBudget.findMany({ where: { period: { in: periods } }, select: { costCenterId: true, period: true, amount: true, note: true } }),
    db.finExpense.findMany({
      // OGS-446: tiền gửi / đầu tư (TK 1281) không phải chi phí → không vào Thực chi (cùng luật loại của P&L).
      where: andWhere<Prisma.FinExpenseWhereInput>(
        { approvalStatus: "DA_DUYET", costCenterId: { not: null }, date: { gte: dbDay(first), lte: dbDay(last) } },
        NON_INVESTMENT_EXPENSE_WHERE,
      ),
      select: { costCenterId: true, date: true, amountExVat: true, vatRate: true },
    }),
  ]);
  return {
    periods,
    costCenters: centers.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    lines: buildBudgetLines({
      periods,
      centers,
      budgets: budgets.map((b) => ({ costCenterId: b.costCenterId, period: b.period, amount: num(b.amount), note: b.note })),
      actuals: expenses.map((e) => ({ costCenterId: e.costCenterId!, period: ymd(e.date)!.slice(0, 7), gross: withVat(num(e.amountExVat), num(e.vatRate)) })),
    }),
  };
}

/**
 * OGS-250: 25 cột sheet 05 — số dư tính trên mọi giao dịch, rồi lọc. OGS-404: tab Ngân hàng & Đối soát lọc theo Kỳ (tháng của ngày Từ;
 * OGS-434: Từ–Đến trọn 1 năm → cả năm), Tài khoản (?account=) và Trạng thái đối soát (?status=) — cùng cách lọc với bảng trên màn (file
 * Xuất Excel / CSV "Bảng đang xem").
 */
export async function loadBankRowsFor(f: FinanceFilters, account: string | null): Promise<BankRow[]> {
  return filterBankRows(await loadBankRows(), { month: bankPeriodOfRange(f.from, f.to), account, status: isBankReconStatus(f.status) ? f.status : null });
}

/** OGS-404: dữ liệu tab Ngân hàng & Đối soát (cả 2 sub-tab). */
export interface BankTabView {
  /** Kỳ: tháng "YYYY-MM" hoặc năm "YYYY" (OGS-434). */
  month: string;
  /** Giao dịch của kỳ + tài khoản đang chọn (CHƯA lọc trạng thái — thẻ đếm cần đủ). */
  rows: BankRow[];
  /** Tài khoản có trong giao dịch (ô Tài khoản). */
  accounts: string[];
  /** Bảng B sheet 06 (mọi tháng, gộp mọi tài khoản). */
  months: MonthRow[];
  /** 4 KPI của kỳ (Bảng B gộp mọi tài khoản). Kỳ năm: + tháng thiếu dữ liệu, chênh lệch theo Closing tháng 12 (OGS-434). */
  summary: BankPeriodSummary;
}

export async function loadBankTabView(f: FinanceFilters, account: string | null): Promise<BankTabView> {
  const month = bankPeriodOfRange(f.from, f.to);
  const [all, months] = await Promise.all([loadBankRows(), loadBankMonthRows()]);
  return {
    month,
    rows: filterBankRows(all, { month, account, status: null }),
    accounts: bankAccountsOf(all),
    months,
    summary: bankSummaryOfPeriod(months, month, ymd(vnDateOnly())!.slice(0, 7)),
  };
}
