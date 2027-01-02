// Tab Tổng quan của /finance — FIN Studio V4 (OGS-401; bản trước: OGS-201 V6.3). THUẦN (không DB, không giờ hệ thống) — đọc DB ở
// finance-v63-queries.ts (loadDashboardView). Test: finance-dashboard-model.test.ts.
//
// Kỳ = TRỌN các tháng từ tháng của ngày Từ tới tháng của ngày Đến (ô chọn tháng ghi Từ–Đến = đầu / cuối tháng; link từ tab khác có thể mang
// khoảng dài hơn). Tiền = số nguyên VND, ngày "YYYY-MM-DD" theo lịch VN.
//  1. Doanh thu ghi nhận = dòng Doanh thu của buildPnlReport cùng kỳ (D1 — revenue-recognition.ts: ngày ghi nhận, trống thì ngày hóa đơn;
//     chỉ loại Doanh thu, trước VAT). Đặt cọc, Thu hộ (TK 3388) không cộng → cùng số tab P&L.
//  2. Số dư ngân hàng = bank-balance-model.ts (đầu kỳ = cuối kỳ trước trên OS, kỳ đầu tiên = Opening FO — OGS-449; + vào − ra; chưa có
//     Opening FO nào → null). Không theo Client / Brand.
//  3. Phải thu / Phải trả = AR & AP Tracker (buildArApAging — cùng hàm tab Công nợ, gồm VAT — D2) dồn tới ngày cuối kỳ (kỳ hiện tại: hôm nay).
//     Phải trả theo luật OGS-403: khoản chi ĐÃ DUYỆT, còn phải trả = gồm VAT − Σ đợt chi (tới ngày tính).
//  4. Thu thực tế / Chi thực tế = Tiền vào / Tiền ra (Money Out + Phí + VAT phí) của sổ ngân hàng trong kỳ — có cả cọc, thu hộ. Dòng tiền
//     ròng = Thu − Chi (KHÔNG phải số dư). OGS-449: BỎ giao dịch "Gửi tiền có kỳ hạn" / "Tất toán tiền gửi" (chuyển tiền nội bộ) — hiện ở 2
//     dòng riêng "Chuyển vào tiền gửi" / "Tất toán tiền gửi"; vì vậy Dòng tiền ròng không còn bằng mức thay đổi số dư tài khoản. Biểu đồ
//     thu – chi cũng bỏ 2 loại này. Số dư ngân hàng (tài khoản thanh toán) giữ nguyên.
//  4b. OGS-449: 4 ô tiền tại ngày cuối kỳ (deposit-model.ts cashAssetsAt): Tài khoản thanh toán = số dư cuối kỳ · Tiền gửi có kỳ hạn · CCTG
//     (mệnh giá, chưa có → giá mua + "Chưa có mệnh giá") · Tổng tiền.
//  4c. OGS-449 (bổ sung 02/01 19:13): Số dư đầu kỳ = cùng 4 số tại ngày TRƯỚC ngày đầu kỳ (TK thanh toán = cuối kỳ trước trên OS — kỳ đầu
//     tiên lấy Opening FO, bank-balance-model.ts). Vốn góp (capital-model.ts) = giao dịch NH "Góp vốn": lũy kế tới cuối kỳ + phát sinh trong
//     kỳ; là dòng tiền tài chính → BỎ khỏi Thu thực tế (và biểu đồ), hiện dòng riêng "Góp vốn".
//  5. Biểu đồ: Tiền vào / ra 3 tháng liền nhau kết thúc ở tháng cuối kỳ. OGS-434: kỳ trọn 1 năm → 12 tháng của năm; tháng chưa có dòng Bảng B
//     hoặc chưa tới → null ("không có dữ liệu", để trống — không vẽ 0).
//  6. P&L nhanh: Doanh thu, Lãi gộp, EBITDA, NPAT của buildPnlReport cùng kỳ + tỷ lệ NPAT / Doanh thu (Doanh thu 0 → null = N/A).
//  7. Việc cần xử lý: phải thu / phải trả quá hạn, sắp đến hạn (≤ DUE_SOON_DAYS ngày), giao dịch NH chưa khớp trong kỳ (Matching Status
//     sheet 05), hóa đơn / khoản chi trong kỳ thiếu chứng từ (docMissing).
//  8. OGS-434 — kỳ trọn 1 năm: ghi chú tháng thiếu dữ liệu (chỉ tháng đã qua / đang chạy): ngân hàng = tháng chưa có dòng Bảng B sheet 06;
//     doanh thu = tháng không có hóa đơn Doanh thu; chi phí = tháng không có khoản chi Ghi P&L. Kỳ khác: không ghi chú (số y như trước).

import { HELD_REVENUE_TYPES } from "@/lib/finance/revenue-tab-model";
import { withVat, type AgingView } from "@/lib/finance/finance-formulas";
import { monthBounds, monthOfYmd, monthsEndingAt } from "@/lib/finance/finance-filter-model";
import { buildPnlReport, EMPTY_FILTERS, parsePeriodKey, type PnlCell, type PnlFilters, type PnlPeriod, type PnlRowKey } from "@/lib/finance/pnl-model";
import { inRevenuePeriod, revenueDateOf } from "@/lib/finance/revenue-recognition";
import { bankBalanceOf, bankFlowsByMonth, type BankBalance } from "@/lib/finance/bank-balance-model";
import { missingMonthsOf } from "@/lib/finance/finance-year-period";
import type { MonthRow } from "@/lib/finance/bank-sheet06-model";
import { docMissing } from "@/lib/finance/finance-model";
import { countsAsRevenue } from "@/lib/finance/finance-catalog";
import { expensePayableOf } from "@/lib/finance/expense-tab-model";
import { cashAssetsAt, dayBefore, depositFlowsByMonth, depositFlowsOf, type CashAssets, type DepositFlowTxn, type DepositValueLike } from "@/lib/finance/deposit-model";
import { capitalByMonth, capitalSummaryOf, type CapitalSummary, type CapitalTxn } from "@/lib/finance/capital-model";

/** Số tháng của biểu đồ thu – chi (mockup V4: 3 tháng). */
export const DASHBOARD_CHART_MONTHS = 3;
/** "Sắp đến hạn": còn 0…7 ngày tới hạn (khớp màu cam của AR & AP Tracker — dueToneOf). */
export const DUE_SOON_DAYS = 7;

/** Hóa đơn của kỳ (đã lọc theo D1 ở DB). */
export interface DashInvoice {
  /** "YYYY-MM-DD" | null. */
  issueDate: string | null;
  /** OGS-401 (D1): Ngày ghi nhận doanh thu "YYYY-MM-DD" | null (trống → theo ngày hóa đơn). */
  revenueRecognitionDate?: string | null;
  amountExVat: number;
  vatRate?: number;
  revenueType: string;
  /** Link chứng từ — thiếu → "Thiếu chứng từ". undefined = không xét. */
  docUrl?: string | null;
}

/** Khoản chi Ghi P&L của kỳ (bảng P&L). */
export interface DashExpense {
  date: string;
  amountExVat: number;
  hasContract: boolean;
  ccCode: string | null;
  /** OGS-250: Category của khoản chi (xếp dòng P&L — pnlLineOfExpense). */
  categoryId: string | null;
}

/** Hóa đơn Doanh thu có ngày ≤ To (Phải thu — Trang chủ Finance): `received` = đã về OGS tới ngày To (DB cộng sẵn). */
export interface DashReceivable {
  amountExVat: number;
  vatRate: number;
  received: number;
}

/** Khoản chi đã duyệt có ngày ≤ To (Phải trả — Trang chủ Finance) — DB đã lọc; `paid` = Σ đợt chi có Ngày chi ≤ To (OGS-403). Thiếu `paid` = 0. */
export interface DashPayable {
  amountExVat: number;
  vatRate: number;
  /** OGS-432: thuế TNCN khấu trừ / phí ngoại tệ — trống (khoản chi cũ) = 0. */
  pitWithheld?: number | null;
  fxFeeAmount?: number | null;
  paid?: number;
}

export interface DashBank {
  date: string;
  direction: string;
  amount: number;
}

// ---------- Hàm cũ dùng chung (Trang chủ Finance OGS-197, CEO) ----------

/** Số dư = vào − ra tới ngày `to` (Trang chủ Finance — không dùng cho thẻ Số dư NH V4). */
export function bankBalanceAt(rows: readonly DashBank[], to: string): number {
  return rows.reduce((s, r) => (r.date > to ? s : r.direction === "IN" ? s + r.amount : r.direction === "OUT" ? s - r.amount : s), 0);
}

/** Còn phải thu của 1 hóa đơn (gồm VAT − đã về OGS; âm = thu thừa). */
export function outstandingOf(inv: DashReceivable): number {
  return withVat(inv.amountExVat, inv.vatRate) - inv.received;
}

/** Phải thu — chỉ cộng hóa đơn còn thiếu (thu thừa không trừ vào hóa đơn khác). */
export function receivableOf(rows: readonly DashReceivable[]): number {
  return rows.reduce((s, r) => {
    const left = outstandingOf(r);
    return left > 0 ? s + left : s;
  }, 0);
}

/** Thẻ 4: Phải trả (AP) — Σ Còn phải trả (Tổng phải trả − đã thanh toán, chỉ phần > 0) của các khoản chi. OGS-432: Tổng phải trả = gồm VAT − thuế TNCN + phí ngoại tệ. */
export function payableOf(rows: readonly DashPayable[]): number {
  return rows.reduce((s, e) => s + Math.max(0, expensePayableOf(e) - (e.paid ?? 0)), 0);
}

// ---------- Kỳ ----------

export interface DashboardRange {
  fromMonth: string;
  toMonth: string;
  /** Các tháng của kỳ, tăng dần. */
  months: string[];
  /** Ngày đầu tháng đầu / ngày cuối tháng cuối. */
  from: string;
  to: string;
}

/** "2026-12" → "2027-01". */
function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Kỳ của Tổng quan từ Từ–Đến: trọn các tháng từ tháng của Từ tới tháng của Đến. */
export function dashboardRange(from: string, to: string): DashboardRange {
  const fromMonth = monthOfYmd(from <= to ? from : to);
  const toMonth = monthOfYmd(from <= to ? to : from);
  const months: string[] = [];
  // Chặn kỳ dài bất thường (link tay) ở 10 năm.
  for (let m = fromMonth; m <= toMonth && months.length < 120; m = nextMonth(m)) months.push(m);
  return { fromMonth, toMonth, months, from: monthBounds(fromMonth).from, to: monthBounds(toMonth).to };
}

/** Tháng của biểu đồ: 3 tháng kết thúc ở tháng cuối kỳ. */
export function dashboardChartMonths(toMonth: string): string[] {
  return monthsEndingAt(toMonth, DASHBOARD_CHART_MONTHS);
}

/** OGS-434: kỳ là trọn 1 năm (12 tháng 01 → 12 cùng năm) → năm "YYYY"; kỳ khác → null. */
export function dashboardYearOf(range: Pick<DashboardRange, "months" | "fromMonth" | "toMonth">): string | null {
  const y = range.fromMonth.slice(0, 4);
  return range.months.length === 12 && range.fromMonth === `${y}-01` && range.toMonth === `${y}-12` ? y : null;
}

/** OGS-434: tháng của biểu đồ theo kỳ — trọn 1 năm → 12 tháng của năm; kỳ khác → 3 tháng kết thúc ở tháng cuối kỳ (dashboardChartMonths). */
export function dashboardChartMonthsOf(range: DashboardRange): string[] {
  return dashboardYearOf(range) ? [...range.months] : dashboardChartMonths(range.toMonth);
}

/** Ngày tính công nợ: ngày cuối kỳ; kỳ chưa qua (cuối kỳ ≥ hôm nay) → hôm nay (đúng tab Công nợ). */
export function dashboardAsOf(range: Pick<DashboardRange, "to">, today: string): string {
  return range.to < today ? range.to : today;
}

/** ?period= của tab P&L cho link "Chi tiết tại tab P&L": 1 tháng → tháng; trọn 1 quý / 1 năm → quý / năm; khoảng khác → tháng cuối kỳ. */
export function pnlPeriodKeyOf(range: DashboardRange): string {
  const [y, m] = range.fromMonth.split("-").map(Number);
  if (range.months.length === 3 && (m - 1) % 3 === 0) return `${y}-Q${(m - 1) / 3 + 1}`;
  if (range.months.length === 12 && m === 1) return String(y);
  return range.toMonth;
}

/** Kỳ của buildPnlReport (chỉ dùng `months` cho số kế hoạch — Tổng quan không hiện kế hoạch). */
function pnlPeriodOf(range: DashboardRange): PnlPeriod {
  const single = range.months.length === 1 ? parsePeriodKey(range.fromMonth) : null;
  if (single) return single;
  return { kind: "month", key: `${range.fromMonth}..${range.toMonth}`, months: range.months, from: range.from, toExclusive: `${nextMonth(range.toMonth)}-01` };
}

// ---------- P&L ----------

export interface DashPnl {
  months: string[];
  rows: { key: PnlRowKey; unit: "money" | "percent"; cells: PnlCell[] }[];
}

/** P&L thực tế từng tháng (cùng dòng / cách tính tab P&L, D1) — file Xuất Excel "P&L theo tháng" / báo cáo CEO. */
export function pnlByMonth(months: readonly string[], invoices: readonly DashInvoice[], expenses: readonly DashExpense[], filters: PnlFilters = EMPTY_FILTERS): DashPnl {
  const reports = months.map((month) => {
    const period = parsePeriodKey(month)!;
    const { from, to } = monthBounds(month);
    return buildPnlReport({
      period,
      filters,
      invoices: invoices
        .filter((i) => inRevenuePeriod({ revenueRecognitionDate: i.revenueRecognitionDate ?? null, issueDate: i.issueDate }, from, to))
        .map((i) => ({ amountExVat: i.amountExVat, revenueType: i.revenueType })),
      expenses: expenses.filter((e) => e.date >= from && e.date <= to).map((e) => ({ amountExVat: e.amountExVat, hasContract: e.hasContract, ccCode: e.ccCode, categoryId: e.categoryId })),
      plan: [],
    });
  });
  const ZERO: PnlCell = { t: "num", v: 0 };
  const first = reports[0]?.rows ?? [];
  return {
    months: [...months],
    rows: first.map(({ key, unit }) => ({ key, unit, cells: reports.map((r) => r.rows.find((x) => x.key === key)?.actual ?? ZERO) })),
  };
}

/** 4 dòng P&L nhanh của Tổng quan (đúng thứ tự). */
export const QUICK_PNL_KEYS = ["REVENUE", "GROSS", "EBITDA", "NPAT"] as const satisfies readonly PnlRowKey[];
export type QuickPnlKey = (typeof QUICK_PNL_KEYS)[number];

export interface QuickPnl {
  /** Kỳ không có hóa đơn và khoản chi nào (trong phạm vi lọc) → mọi dòng "Chưa có dữ liệu". */
  empty: boolean;
  values: Record<QuickPnlKey, number>;
  /** NPAT / Doanh thu (tỷ lệ, 0.233 = 23,3%); null khi Doanh thu = 0 / chưa có → N/A. */
  npatRatio: number | null;
}

// ---------- Việc cần xử lý ----------

export const DASH_ALERT_KEYS = ["AR_OVERDUE", "AP_OVERDUE", "AR_DUE", "AP_DUE", "UNMATCHED", "DOC_INVOICE", "DOC_EXPENSE"] as const;
export type DashAlertKey = (typeof DASH_ALERT_KEYS)[number];
/** Nơi nút "Xử lý" dẫn tới: tab Công nợ phần AR / AP, tab Đối soát, tab Doanh thu & Hóa đơn > Hóa đơn, tab Chi phí > Khoản chi. */
export type DashAlertTarget = "ar" | "ap" | "recon" | "invoices" | "expenses";
export const DASH_ALERT_TARGET: Record<DashAlertKey, DashAlertTarget> = {
  AR_OVERDUE: "ar",
  AP_OVERDUE: "ap",
  AR_DUE: "ar",
  AP_DUE: "ap",
  UNMATCHED: "recon",
  DOC_INVOICE: "invoices",
  DOC_EXPENSE: "expenses",
};
/** Badge: đỏ = quá hạn; cam = chờ xử lý. */
export const DASH_ALERT_TONE: Record<DashAlertKey, "red" | "amber"> = {
  AR_OVERDUE: "red",
  AP_OVERDUE: "red",
  AR_DUE: "amber",
  AP_DUE: "amber",
  UNMATCHED: "amber",
  DOC_INVOICE: "amber",
  DOC_EXPENSE: "amber",
};

export interface DashAlert {
  key: DashAlertKey;
  target: DashAlertTarget;
  count: number;
  amount: number;
}

/** Giao dịch NH trong kỳ (Matching Status sheet 05 tính từ Số đã khớp). */
export interface DashBankTxn {
  direction: string;
  amount: number;
  /** Σ Amount matched của các dòng khớp MAT. */
  matched: number;
  /** OGS-451: Phí + VAT phí của giao dịch (trống = 0). */
  fees?: number;
}

/** Khoản chi trong kỳ (mọi khoản, kể cả không Ghi P&L) — xét thiếu chứng từ. */
export interface DashDocExpense {
  amountExVat: number;
  vatRate: number;
  docUrl: string | null;
}

/** Quá hạn / sắp đến hạn của 1 bảng tuổi nợ. */
export function agingAlerts(view: AgingView): { overdue: { count: number; amount: number }; dueSoon: { count: number; amount: number } } {
  const overdue = { count: 0, amount: 0 };
  const dueSoon = { count: 0, amount: 0 };
  for (const r of view.rows) {
    if (r.daysOverdue > 0) {
      overdue.count++;
      overdue.amount += r.outstanding;
    } else if (r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= DUE_SOON_DAYS) {
      dueSoon.count++;
      dueSoon.amount += r.outstanding;
    }
  }
  return { overdue, dueSoon };
}

/**
 * Giao dịch chưa khớp: |Số đã khớp − số tiền| > 1₫ (matchingStatusOf); số tiền = phần chưa khớp. OGS-451: giao dịch chiều Ra có Phí / VAT
 * phí đã khớp đúng Money Out + Phí + VAT phí (±1 ₫ — giao dịch thẻ) cũng tính là đã khớp, cùng luật tab Ngân hàng & Đối soát.
 */
export function unmatchedOf(txns: readonly DashBankTxn[]): { count: number; amount: number } {
  let count = 0;
  let amount = 0;
  for (const t of txns) {
    const left = t.amount - t.matched;
    if (Math.abs(left) <= 1) continue;
    if (t.direction !== "IN" && t.amount > 0 && (t.fees ?? 0) > 0 && Math.abs(left + (t.fees ?? 0)) <= 1) continue;
    count++;
    amount += Math.abs(left);
  }
  return { count, amount };
}

// ---------- Màn hình ----------

/** 1 cột biểu đồ thu – chi. null = tháng không có dữ liệu (chưa có dòng Bảng B) hoặc chưa tới — chỉ ở kỳ năm (OGS-434). */
export interface DashChartMonth {
  month: string;
  moneyIn: number | null;
  /** Money Out + Phí + VAT phí. */
  totalOut: number | null;
}

/** OGS-434: tháng thiếu dữ liệu của kỳ năm (tăng dần, "YYYY-MM"); kỳ khác → mảng rỗng. */
export interface DashMissing {
  /** Chưa có dòng Bảng B sheet 06 (Số dư NH, Thu / Chi thực tế). */
  bank: string[];
  /** Không có hóa đơn Doanh thu (Doanh thu ghi nhận). */
  revenue: string[];
  /** Không có khoản chi Ghi P&L (P&L nhanh). */
  expense: string[];
}

/** OGS-449: Thu / Chi thực tế của kỳ (đã bỏ tiền gửi, góp vốn) + 2 dòng tiền gửi + dòng Góp vốn. */
export interface DashCash {
  /** Thu thực tế = Tiền vào − Tất toán tiền gửi − Góp vốn. */
  actualIn: number;
  /** Chi thực tế = Tiền ra (gồm phí) − Chuyển vào tiền gửi. */
  actualOut: number;
  /** Dòng tiền ròng = Thu thực tế − Chi thực tế. */
  net: number;
  /** Chuyển vào tiền gửi (giao dịch "Gửi tiền có kỳ hạn"). */
  toDeposit: number;
  /** Tất toán tiền gửi (giao dịch "Tất toán tiền gửi"). */
  fromDeposit: number;
  /** Góp vốn trong kỳ (giao dịch "Góp vốn" — dòng tiền tài chính). */
  capital: number;
}

/** OGS-449: Thu / Chi thực tế từ số ngân hàng của kỳ, bỏ tiền chuyển vào / tất toán tiền gửi và góp vốn (`capital` = góp vốn trong kỳ). */
export function actualCashOf(bank: Pick<BankBalance, "moneyIn" | "totalOut">, txns: readonly DepositFlowTxn[], from: string, to: string, capital = 0): DashCash {
  const d = depositFlowsOf(txns, from, to);
  const actualIn = bank.moneyIn - d.fromDeposit - capital;
  const actualOut = bank.totalOut - d.toDeposit;
  return { actualIn, actualOut, net: actualIn - actualOut, toDeposit: d.toDeposit, fromDeposit: d.fromDeposit, capital };
}

export interface DashboardView {
  range: DashboardRange;
  /** OGS-434: kỳ trọn 1 năm → "YYYY" (ô kỳ / tiêu đề "Cả năm 2026", biểu đồ 12 tháng); kỳ khác → null. */
  year: string | null;
  /** Ngày tính Phải thu / Phải trả. */
  asOf: string;
  /** Kỳ chứa hôm nay (pill "Kỳ đang mở"). */
  current: boolean;
  /** Đang lọc Client / Brand → thẻ Số dư NH / Thu – Chi ghi chú "Không theo bộ lọc Client / Brand". */
  scoped: boolean;
  /** Kỳ không có hóa đơn, khoản chi, giao dịch NH, số dư đầu kỳ nào → thông báo trống (không hiện số 0). */
  empty: boolean;
  /** Doanh thu ghi nhận; null = kỳ chưa có hóa đơn Doanh thu nào → "Chưa có dữ liệu". */
  revenue: number | null;
  /** Đặt cọc + Thu hộ (gồm VAT) có ngày trong kỳ — tách khỏi doanh thu (callout đối chiếu). */
  held: number;
  bank: BankBalance;
  /** OGS-449: Thu / Chi thực tế (bỏ tiền gửi) + Chuyển vào / Tất toán tiền gửi. */
  cash: DashCash;
  /** OGS-449: 4 ô tiền tại ngày cuối kỳ (Tài khoản thanh toán · Tiền gửi có kỳ hạn · CCTG · Tổng tiền). */
  assets: CashAssets;
  /** OGS-449: Số dư đầu kỳ — cùng 4 số tại ngày trước ngày đầu kỳ (TK thanh toán = cuối kỳ trước trên OS). */
  openingAssets: CashAssets;
  /** OGS-449: Vốn góp lũy kế tới cuối kỳ + phát sinh trong kỳ (+ các đợt). */
  capital: CapitalSummary;
  chart: DashChartMonth[];
  missing: DashMissing;
  receivable: { total: number; overdue: number; count: number };
  payable: { total: number; overdue: number; count: number };
  pnl: QuickPnl;
  alerts: DashAlert[];
}

export function buildDashboard(input: {
  from: string;
  to: string;
  today: string;
  scoped: boolean;
  /** Bộ lọc Client / Brand (truyền cho buildPnlReport như tab P&L). */
  pnlFilters?: PnlFilters;
  /** Hóa đơn có ngày D1 trong kỳ (mọi loại). */
  invoices: readonly DashInvoice[];
  /** Khoản chi Ghi P&L có ngày trong kỳ. */
  expenses: readonly DashExpense[];
  /** Bảng B sheet 06 các tháng từ tháng đầu biểu đồ / kỳ tới tháng cuối kỳ. */
  bankRows: readonly MonthRow[];
  ar: AgingView;
  ap: AgingView;
  /** Giao dịch NH có ngày trong kỳ. */
  bankTxns: readonly DashBankTxn[];
  /** Khoản chi có ngày trong kỳ (mọi khoản). */
  docExpenses: readonly DashDocExpense[];
  /** OGS-449: giao dịch NH "Gửi tiền có kỳ hạn" / "Tất toán tiền gửi" từ tháng đầu biểu đồ / kỳ tới cuối kỳ. Thiếu = không có. */
  depositTxns?: readonly DepositFlowTxn[];
  /** OGS-449: mọi khoản Tiền gửi & CCTG. Thiếu = không có. */
  deposits?: readonly DepositValueLike[];
  /** OGS-449: giao dịch NH "Góp vốn" tới cuối kỳ (mọi ngày trước đó — cần cho lũy kế). Thiếu = không có. */
  capitalTxns?: readonly CapitalTxn[];
}): DashboardView {
  const range = dashboardRange(input.from, input.to);
  const asOf = dashboardAsOf(range, input.today);
  const inPeriod = input.invoices.filter((i) => inRevenuePeriod({ revenueRecognitionDate: i.revenueRecognitionDate ?? null, issueDate: i.issueDate }, range.from, range.to));
  const report = buildPnlReport({
    period: pnlPeriodOf(range),
    filters: input.pnlFilters ?? EMPTY_FILTERS,
    invoices: inPeriod.map((i) => ({ amountExVat: i.amountExVat, revenueType: i.revenueType })),
    expenses: input.expenses
      .filter((e) => e.date >= range.from && e.date <= range.to)
      .map((e) => ({ amountExVat: e.amountExVat, hasContract: e.hasContract, ccCode: e.ccCode, categoryId: e.categoryId })),
    plan: [],
  });
  const actual = (key: PnlRowKey): number => {
    const c = report.rows.find((r) => r.key === key)?.actual;
    return c?.t === "num" ? c.v : 0;
  };
  const values = { REVENUE: actual("REVENUE"), GROSS: actual("GROSS"), EBITDA: actual("EBITDA"), NPAT: actual("NPAT") };
  const hasRevenueInvoice = inPeriod.some((i) => countsAsRevenue(i.revenueType));
  const bank = bankBalanceOf(input.bankRows, range.fromMonth, range.toMonth);
  const year = dashboardYearOf(range);
  const currentMonth = input.today.slice(0, 7);
  const bankMonths = new Set(input.bankRows.map((r) => r.month));
  const depositTxns = input.depositTxns ?? [];
  const byMonth = depositFlowsByMonth(depositTxns);
  const capitalTxns = input.capitalTxns ?? [];
  const capitalMonths = capitalByMonth(capitalTxns);
  const capital = capitalSummaryOf(capitalTxns, range.from, range.to);
  // OGS-449: biểu đồ thu – chi bỏ tiền chuyển vào / tất toán tiền gửi và góp vốn (như Thu / Chi thực tế).
  const flows = bankFlowsByMonth(input.bankRows, dashboardChartMonthsOf(range)).map((c) => {
    const d = byMonth.get(c.month);
    const cap = capitalMonths.get(c.month) ?? 0;
    return d || cap ? { ...c, moneyIn: c.moneyIn - (d?.fromDeposit ?? 0) - cap, totalOut: c.totalOut - (d?.toDeposit ?? 0) } : c;
  });
  // Kỳ năm: tháng chưa có dòng Bảng B / chưa tới → null (để trống). Kỳ khác: y như trước (tháng không có giao dịch = 0).
  const chart: DashChartMonth[] = year
    ? flows.map((c) => (c.month > currentMonth || !bankMonths.has(c.month) ? { month: c.month, moneyIn: null, totalOut: null } : c))
    : flows;
  const missing: DashMissing = year
    ? {
        bank: missingMonthsOf(bankMonths, range.months, currentMonth),
        revenue: missingMonthsOf(
          inPeriod.filter((i) => countsAsRevenue(i.revenueType)).map((i) => (revenueDateOf({ revenueRecognitionDate: i.revenueRecognitionDate ?? null, issueDate: i.issueDate }) ?? "").slice(0, 7)),
          range.months,
          currentMonth,
        ),
        expense: missingMonthsOf(
          input.expenses.map((e) => e.date.slice(0, 7)),
          range.months,
          currentMonth,
        ),
      }
    : { bank: [], revenue: [], expense: [] };

  const arA = agingAlerts(input.ar);
  const apA = agingAlerts(input.ap);
  const unmatched = unmatchedOf(input.bankTxns);
  const docInv = inPeriod.filter((i) => i.docUrl !== undefined && docMissing(i.docUrl));
  const docExp = input.docExpenses.filter((e) => docMissing(e.docUrl));
  const alertOf = (key: DashAlertKey, v: { count: number; amount: number }): DashAlert => ({ key, target: DASH_ALERT_TARGET[key], ...v });
  const alerts = [
    alertOf("AR_OVERDUE", arA.overdue),
    alertOf("AP_OVERDUE", apA.overdue),
    alertOf("AR_DUE", arA.dueSoon),
    alertOf("AP_DUE", apA.dueSoon),
    alertOf("UNMATCHED", unmatched),
    alertOf("DOC_INVOICE", { count: docInv.length, amount: docInv.reduce((s, i) => s + withVat(i.amountExVat, i.vatRate ?? 0), 0) }),
    alertOf("DOC_EXPENSE", { count: docExp.length, amount: docExp.reduce((s, e) => s + withVat(e.amountExVat, e.vatRate), 0) }),
  ].filter((a) => a.count > 0);

  return {
    range,
    year,
    asOf,
    current: range.from <= input.today && input.today <= range.to,
    scoped: input.scoped,
    empty: input.invoices.length === 0 && input.expenses.length === 0 && input.docExpenses.length === 0 && !bank.hasActivity && bank.opening === null,
    revenue: hasRevenueInvoice ? values.REVENUE : null,
    held: inPeriod
      .filter((i) => (HELD_REVENUE_TYPES as readonly string[]).includes(i.revenueType))
      .reduce((s, i) => s + withVat(i.amountExVat, i.vatRate ?? 0), 0),
    bank,
    cash: actualCashOf(bank, depositTxns, range.from, range.to, capital.inPeriod),
    assets: cashAssetsAt(bank.closing, input.deposits ?? [], range.to),
    openingAssets: cashAssetsAt(bank.opening, input.deposits ?? [], dayBefore(range.from)),
    capital,
    chart,
    missing,
    receivable: { total: input.ar.total, overdue: arA.overdue.amount, count: input.ar.rows.length },
    payable: { total: input.ap.total, overdue: apA.overdue.amount, count: input.ap.rows.length },
    pnl: { empty: report.empty, values, npatRatio: hasRevenueInvoice && values.REVENUE !== 0 ? values.NPAT / values.REVENUE : null },
    alerts,
  };
}
