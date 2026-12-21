// Tab Dashboard của /finance V6.3 (OGS-201, màn W09): 4 thẻ số + bảng P&L 3 tháng gần nhất. THUẦN (không DB) — đọc DB ở
// finance-dashboard-queries.ts. Test: finance-dashboard-model.test.ts.
//
// Cách tính (spec mục 7 + 12, Anna duyệt 21/12; tiền = số nguyên VND, ngày "YYYY-MM-DD" theo lịch VN):
//  1. Doanh thu ghi nhận tháng (chưa VAT) = Σ tiền trước VAT của hóa đơn loại Doanh thu (countsAsRevenue — OGS-182) có ngày hóa đơn
//     trong THÁNG CHỨA NGÀY To. Đặt cọc, Thu hộ (TK 3388) không cộng.
//  2. Số dư ngân hàng = Σ giao dịch NH chiều Vào − Σ chiều Ra có ngày ≤ To (bảng giao dịch NH chưa có cột số dư theo tài khoản).
//     Không theo bộ lọc Client / Brand (giao dịch NH không gắn dự án).
//  3. Phải thu (AR) = Σ phần còn phải thu (gồm VAT − đã về OGS tới ngày To) của hóa đơn loại Doanh thu có ngày hóa đơn ≤ To và chưa thu đủ.
//     "Đã về OGS" như tab Hóa đơn (legCountsAsReceived), chỉ chặng có ngày ≤ To.
//  4. Phải trả (AP) = Σ tiền gồm VAT của khoản chi có ngày ≤ To mà tới ngày To chưa trả (chưa nối giao dịch NH chiều Ra, hoặc giao dịch
//     nối có ngày sau To). Khoản chi trả 1 lần (1 giao dịch NH) nên "chưa trả đủ" = chưa trả.
//  5. Bảng P&L: 3 tháng liền nhau kết thúc ở tháng chứa ngày To — đúng dòng và cách tính số thực tế của tab P&L (buildPnlReport).

import { countsAsRevenue } from "@/lib/finance/finance-catalog";
import { legCountsAsReceived, withVat, type LegFact } from "@/lib/finance/finance-formulas";
import { monthBounds, monthOfYmd, monthsEndingAt } from "@/lib/finance/finance-filter-model";
import { buildPnlReport, EMPTY_FILTERS, parsePeriodKey, type PnlCell, type PnlRowKey } from "@/lib/finance/pnl-model";

/** Số tháng của bảng P&L trên Dashboard. */
export const DASHBOARD_PNL_MONTHS = 3;

export interface DashInvoice {
  /** "YYYY-MM-DD" | null (chưa có ngày hóa đơn — không vào thẻ nào theo ngày). */
  issueDate: string | null;
  amountExVat: number;
  vatRate: number;
  revenueType: string;
  legs: readonly (LegFact & { date: string })[];
}

export interface DashExpense {
  date: string;
  amountExVat: number;
  vatRate: number;
  /** Ngày giao dịch NH chiều Ra đã nối; null = chưa trả. */
  paidDate: string | null;
  hasContract: boolean;
  ccCode: string | null;
}

export interface DashBank {
  date: string;
  direction: string;
  amount: number;
}

/** Thẻ 1: doanh thu ghi nhận (chưa VAT) của tháng "YYYY-MM". */
export function revenueOfMonth(invoices: readonly Pick<DashInvoice, "issueDate" | "amountExVat" | "revenueType">[], month: string): number {
  return invoices.reduce((s, i) => (i.issueDate && monthOfYmd(i.issueDate) === month && countsAsRevenue(i.revenueType) ? s + i.amountExVat : s), 0);
}

/** Thẻ 2: số dư = vào − ra tới ngày `to`. */
export function bankBalanceAt(rows: readonly DashBank[], to: string): number {
  return rows.reduce((s, r) => (r.date > to ? s : r.direction === "IN" ? s + r.amount : r.direction === "OUT" ? s - r.amount : s), 0);
}

/** Còn phải thu của 1 hóa đơn tới ngày `to` (gồm VAT − đã về OGS tới ngày đó; âm = thu thừa). */
export function outstandingAt(inv: Pick<DashInvoice, "amountExVat" | "vatRate" | "legs">, to: string): number {
  const received = inv.legs.reduce((s, l) => (l.date <= to && legCountsAsReceived(l) ? s + l.amount : s), 0);
  return withVat(inv.amountExVat, inv.vatRate) - received;
}

/** Thẻ 3: Phải thu (AR) tới ngày `to`. */
export function receivableAt(invoices: readonly DashInvoice[], to: string): number {
  return invoices.reduce((s, i) => {
    if (!i.issueDate || i.issueDate > to || !countsAsRevenue(i.revenueType)) return s;
    const left = outstandingAt(i, to);
    return left > 0 ? s + left : s;
  }, 0);
}

/** Thẻ 4: Phải trả (AP) tới ngày `to`. */
export function payableAt(expenses: readonly DashExpense[], to: string): number {
  return expenses.reduce((s, e) => (e.date > to || (e.paidDate !== null && e.paidDate <= to) ? s : s + withVat(e.amountExVat, e.vatRate)), 0);
}

export interface DashPnlRow {
  key: PnlRowKey;
  unit: "money" | "percent";
  /** Số thực tế từng tháng (cùng thứ tự `months`). */
  cells: PnlCell[];
}

export interface DashPnl {
  months: string[];
  rows: DashPnlRow[];
}

/** Bảng P&L thực tế của các tháng (cùng dòng / cách tính tab P&L). Dòng CC lạ chỉ có ở 1 tháng → tháng khác = 0. */
export function pnlByMonth(months: readonly string[], invoices: readonly DashInvoice[], expenses: readonly DashExpense[]): DashPnl {
  const reports = months.map((month) => {
    const period = parsePeriodKey(month)!;
    const { from, to } = monthBounds(month);
    const inMonth = (d: string | null) => !!d && d >= from && d <= to;
    return buildPnlReport({
      period,
      filters: EMPTY_FILTERS,
      invoices: invoices.filter((i) => inMonth(i.issueDate)).map((i) => ({ amountExVat: i.amountExVat, revenueType: i.revenueType })),
      expenses: expenses.filter((e) => inMonth(e.date)).map((e) => ({ amountExVat: e.amountExVat, hasContract: e.hasContract, ccCode: e.ccCode })),
      plan: [],
    });
  });
  // Thứ tự dòng: theo tháng nhiều dòng nhất (CC01–CC04 luôn có; CC lạ thêm vào trước "Chưa phân loại").
  const keys: { key: PnlRowKey; unit: "money" | "percent" }[] = [];
  for (const r of reports) {
    for (const row of r.rows) {
      if (keys.some((k) => k.key === row.key)) continue;
      const at = row.key.startsWith("CC:") ? keys.findIndex((k) => k.key === "UNCLASSIFIED") : -1;
      if (at >= 0) keys.splice(at, 0, { key: row.key, unit: row.unit });
      else keys.push({ key: row.key, unit: row.unit });
    }
  }
  const ZERO: PnlCell = { t: "num", v: 0 };
  return {
    months: [...months],
    rows: keys.map(({ key, unit }) => ({ key, unit, cells: reports.map((r) => r.rows.find((x) => x.key === key)?.actual ?? ZERO) })),
  };
}

export interface DashboardView {
  /** Ngày To của bộ lọc. */
  to: string;
  /** Tháng của thẻ Doanh thu ("YYYY-MM") = tháng chứa ngày To. */
  month: string;
  revenueMonth: number;
  bankBalance: number;
  receivable: number;
  payable: number;
  /** Đang lọc Client / Brand → thẻ Số dư NH ghi chú "Không theo bộ lọc Client / Brand". */
  scoped: boolean;
  /** Không có hóa đơn, khoản chi, giao dịch NH nào tới ngày To theo bộ lọc → màn báo "Chưa có dữ liệu". */
  empty: boolean;
  pnl: DashPnl;
}

/** Tháng của bảng P&L: 3 tháng kết thúc ở tháng chứa ngày To. */
export function dashboardMonths(to: string): string[] {
  return monthsEndingAt(monthOfYmd(to), DASHBOARD_PNL_MONTHS);
}

export function buildDashboard(input: {
  to: string;
  scoped: boolean;
  invoices: readonly DashInvoice[];
  expenses: readonly DashExpense[];
  bank: readonly DashBank[];
}): DashboardView {
  const month = monthOfYmd(input.to);
  return {
    to: input.to,
    month,
    revenueMonth: revenueOfMonth(input.invoices, month),
    bankBalance: bankBalanceAt(input.bank, input.to),
    receivable: receivableAt(input.invoices, input.to),
    payable: payableAt(input.expenses, input.to),
    scoped: input.scoped,
    empty: input.invoices.length === 0 && input.expenses.length === 0 && input.bank.every((b) => b.date > input.to || b.amount === 0),
    pnl: pnlByMonth(dashboardMonths(input.to), input.invoices, input.expenses),
  };
}
