// Tab "Dòng tiền & Công nợ" của CEO Command Center — phần mới của OGS-340 (6 KPI · 4 biểu đồ · Top 5). Luật THUẦN (không DB, không giờ hệ
// thống), test: ceo-cash-model.test.ts. Đọc DB: ceo-cash-server.ts. 5 thẻ cũ (trước VAT) vẫn ở ceo-ops-model.ts.
//
// Kỳ = bộ chọn kỳ CHUNG (Năm / Quý / Tháng / Từ đầu năm đến nay). Mọi số tiền ở đây GỒM VAT (tiền thật như Tab 1):
//  - Tiền thực thu / Tiền thực chi: tổng giao dịch ngân hàng (sheet 05) Vào / Ra có ngày trong kỳ. Thực chi cộng cả phí + VAT phí ngân hàng
//    để Số dư đầu kỳ + Thực thu − Thực chi = Số dư cuối kỳ (như "Closing tính lại" của Đối soát ngân hàng — bank-sheet06-model.ts).
//    "Trong đó cọc / thu hộ" = phần giao dịch Vào đã nối chặng thu của hóa đơn loại Đặt cọc / Thu hộ (không quá số tiền giao dịch). Cọc / thu
//    hộ chỉ nằm trong Thực thu — không vào doanh thu, Đã thu dịch vụ, Dự thu hay khối E của Tab 1.
//  - Dòng tiền thuần = Thực thu − Thực chi.
//  - Số dư tiền (Cash balance) = số dư cuối tháng (Closing sao kê) Tài chính nhập cho THÁNG CUỐI của kỳ; chưa nhập → "Chưa có dữ liệu" (null,
//    không phải 0).
//  - Công nợ phải thu / Quá hạn / Tuổi nợ: lấy nguyên AR & AP Tracker của Finance (buildArApAging — cùng 4 khoảng AGING_BUCKETS), tính tới
//    hôm nay như màn Finance (AR & AP không có kỳ). Quá hạn = mọi khoảng trừ "Chưa đến hạn".
//  - Dự báo 30/60/90 ngày (tính từ hôm nay): thu = phần còn nợ của hóa đơn chưa thu theo hạn; chi = khoản chi chưa trả theo hạn (đúng các dòng
//    AR / AP). Đã quá hạn hoặc chưa có hạn → mốc 30 ngày. Hạn sau 90 ngày không vào 3 mốc (đếm riêng để ghi chú).
//  - Top 5 cần thu = hóa đơn chưa thu (dòng AR); cần chi = khoản chi chưa trả (dòng AP) + yêu cầu chi "Được chi" của các ngân sách trong kỳ.
//    Quá hạn lên trước, rồi số tiền giảm dần.
//  - Ngân sách duyệt so với Đã chi theo tháng: đúng các ngân sách của 2 thẻ Ngân sách / Đã chi (budgetsInScope), chia theo tháng của ngân sách.
// OGS-361 (dựng lại giao diện theo mockup — chỉ GHÉP số từ cùng nguồn, không thêm cách tính tiền):
//  - Số dư đầu kỳ = Closing sao kê của tháng liền trước tháng đầu kỳ (cùng luật Số dư tiền); chưa nhập → "Chưa có dữ liệu".
//  - Công nợ theo khách = gom dòng AR theo khách của hóa đơn (luật khách khối E); Đã thu = Đã thu trong kỳ của khách ở khối E.
//  - Chờ xử lý = dòng AR / AP quá hạn hoặc đến hạn trong 7 ngày tới, tối đa 6 dòng.

import type { Ymd } from "@/lib/calendar-time";
import { AGING_BUCKETS, OVERDUE_BUCKETS, type AgingBucket, type AgingRow, type AgingView } from "@/lib/finance/finance-formulas";
import type { OpsBudgetFact } from "@/lib/ceo/ceo-ops-model";

// ---------- Giao dịch ngân hàng · 4 KPI tiền ----------

export interface CashBankTxnFact {
  date: Ymd;
  /** IN (Vào) | OUT (Ra) — như moneyInOf / moneyOutOf của sheet 05: khác IN là Ra. */
  direction: string;
  amount: number;
  fee: number;
  feeVat: number;
  /** Tổng tiền các chặng thu của hóa đơn Đặt cọc / Thu hộ đã nối giao dịch này. */
  depositCollectionLegs: number;
}

export interface CashStatementFact {
  /** "YYYY-MM". */
  month: string;
  /** Closing (sao kê) Tài chính nhập; null = chưa nhập. */
  closing: number | null;
}

export interface CashPeriodLike {
  from: Ymd;
  to: Ymd;
  months: readonly string[];
}

const inRange = (d: Ymd, p: CashPeriodLike) => d >= p.from && d <= p.to;
const isIn = (t: Pick<CashBankTxnFact, "direction">) => t.direction === "IN";

/** Tiền vào của 1 giao dịch (Money In). */
export const txnInflow = (t: CashBankTxnFact): number => (isIn(t) ? t.amount : 0);
/** Tiền ra của 1 giao dịch: Money Out + phí + VAT phí (phí trừ vào số dư cả khi giao dịch là chiều Vào). */
export const txnOutflow = (t: CashBankTxnFact): number => (isIn(t) ? 0 : t.amount) + t.fee + t.feeVat;
/** Phần cọc / thu hộ của 1 giao dịch: chỉ giao dịch Vào, không quá số tiền giao dịch. */
export const txnDepositCollection = (t: CashBankTxnFact): number => (isIn(t) ? Math.min(Math.max(t.depositCollectionLegs, 0), t.amount) : 0);

export type CashBalance = { kind: "value"; month: string; amount: number } | { kind: "missing"; month: string | null };

export interface CashKpis {
  inflow: number;
  /** Trong đó cọc / thu hộ (đã nằm trong inflow). */
  depositCollection: number;
  outflow: number;
  net: number;
  balance: CashBalance;
  /** OGS-361: Số dư đầu kỳ = số dư cuối tháng liền trước tháng đầu kỳ (cùng luật Số dư tiền). */
  opening: CashBalance;
}

/** Tháng liền trước "YYYY-MM" ("2026-01" → "2025-12"). */
export function prevMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Tháng của Số dư đầu kỳ (tháng liền trước tháng đầu kỳ); kỳ chưa có tháng nào → null. */
export const openingMonthOf = (period: CashPeriodLike): string | null => (period.months.length ? prevMonth(period.months[0]) : null);

/** Số dư cuối tháng cuối của kỳ; kỳ chưa có tháng nào (YTD năm chưa tới) hoặc tháng đó chưa nhập → missing. */
export function cashBalanceOf(statements: readonly CashStatementFact[], period: CashPeriodLike): CashBalance {
  const month = period.months.length ? period.months[period.months.length - 1] : null;
  if (!month) return { kind: "missing", month: null };
  const row = statements.find((s) => s.month === month);
  return row && row.closing !== null ? { kind: "value", month, amount: row.closing } : { kind: "missing", month };
}

/** OGS-361: Số dư đầu kỳ = Closing tháng liền trước tháng đầu kỳ; kỳ chưa bắt đầu hoặc tháng đó chưa nhập → missing (không phải 0). */
export function openingBalanceOf(statements: readonly CashStatementFact[], period: CashPeriodLike): CashBalance {
  const month = openingMonthOf(period);
  if (!month) return { kind: "missing", month: null };
  const row = statements.find((s) => s.month === month);
  return row && row.closing !== null ? { kind: "value", month, amount: row.closing } : { kind: "missing", month };
}

export function buildCashKpis(txns: readonly CashBankTxnFact[], statements: readonly CashStatementFact[], period: CashPeriodLike): CashKpis {
  let inflow = 0;
  let outflow = 0;
  let depositCollection = 0;
  for (const t of txns) {
    if (!inRange(t.date, period)) continue;
    inflow += txnInflow(t);
    outflow += txnOutflow(t);
    depositCollection += txnDepositCollection(t);
  }
  return {
    inflow,
    depositCollection,
    outflow,
    net: inflow - outflow,
    balance: cashBalanceOf(statements, period),
    opening: openingBalanceOf(statements, period),
  };
}

export interface CashMonthPoint {
  month: string;
  inflow: number;
  outflow: number;
  net: number;
}

/** Biểu đồ Dòng tiền theo tháng: mỗi tháng của kỳ 1 điểm (tháng không có giao dịch = 0); cộng các tháng = 3 KPI tiền. */
export function buildCashMonthly(txns: readonly CashBankTxnFact[], period: CashPeriodLike): CashMonthPoint[] {
  const by = new Map(period.months.map((m) => [m, { inflow: 0, outflow: 0 }]));
  for (const t of txns) {
    if (!inRange(t.date, period)) continue;
    const p = by.get(t.date.slice(0, 7));
    if (!p) continue;
    p.inflow += txnInflow(t);
    p.outflow += txnOutflow(t);
  }
  return period.months.map((month) => {
    const p = by.get(month)!;
    return { month, inflow: p.inflow, outflow: p.outflow, net: p.inflow - p.outflow };
  });
}

// ---------- Công nợ (AR & AP của Finance) ----------

export interface CashDebtKpis {
  receivable: number;
  overdue: number;
  overdueCount: number;
}

/** Phải thu = tổng AR; Quá hạn = 3 khoảng quá hạn của AR (OGS-405: không gồm "Chưa đến hạn", "Không có hạn") — đúng số của Tab 6. */
export function debtKpisOf(ar: AgingView): CashDebtKpis {
  const late = ar.buckets.filter((b) => OVERDUE_BUCKETS.includes(b.key));
  return { receivable: ar.total, overdue: late.reduce((s, b) => s + b.total, 0), overdueCount: late.reduce((s, b) => s + b.count, 0) };
}

export interface CashAgingPoint {
  key: AgingBucket;
  receivable: number;
  payable: number;
}

/** Biểu đồ tuổi nợ: đúng 5 khoảng của AR & AP Finance (OGS-405: thêm "Không có hạn" — tổng các khoảng = Tổng còn nợ), phải thu cạnh phải trả. */
export function buildAgingChart(ar: AgingView, ap: AgingView): CashAgingPoint[] {
  const total = (v: AgingView, key: AgingBucket) => v.buckets.find((b) => b.key === key)?.total ?? 0;
  return AGING_BUCKETS.map((key) => ({ key, receivable: total(ar, key), payable: total(ap, key) }));
}

export const FORECAST_WINDOWS = ["D30", "D60", "D90"] as const;
export type ForecastWindow = (typeof FORECAST_WINDOWS)[number];

/** Mốc của 1 khoản theo số ngày còn tới hạn: quá hạn / chưa có hạn / ≤ 30 → D30; ≤ 60 → D60; ≤ 90 → D90; sau 90 ngày → null. */
export function forecastWindowOf(daysLeft: number | null): ForecastWindow | null {
  if (daysLeft === null || daysLeft <= 30) return "D30";
  if (daysLeft <= 60) return "D60";
  if (daysLeft <= 90) return "D90";
  return null;
}

export interface CashForecastPoint {
  key: ForecastWindow;
  inflow: number;
  outflow: number;
  net: number;
}

export interface CashForecast {
  points: CashForecastPoint[];
  /** Khoản có hạn sau 90 ngày (không vào 3 mốc). */
  later: { inflow: number; outflow: number; count: number };
}

export function buildForecast(ar: readonly AgingRow[], ap: readonly AgingRow[]): CashForecast {
  const sums = new Map(FORECAST_WINDOWS.map((k) => [k, { inflow: 0, outflow: 0 }]));
  const later = { inflow: 0, outflow: 0, count: 0 };
  const add = (rows: readonly AgingRow[], side: "inflow" | "outflow") => {
    for (const r of rows) {
      if (r.outstanding <= 0) continue;
      const w = forecastWindowOf(r.daysLeft);
      if (w) sums.get(w)![side] += r.outstanding;
      else {
        later[side] += r.outstanding;
        later.count++;
      }
    }
  };
  add(ar, "inflow");
  add(ap, "outflow");
  return {
    points: FORECAST_WINDOWS.map((key) => {
      const s = sums.get(key)!;
      return { key, inflow: s.inflow, outflow: s.outflow, net: s.inflow - s.outflow };
    }),
    later,
  };
}

// ---------- Top 5 ----------

export type CashTopKind = "INVOICE" | "EXPENSE" | "SPEND";

export interface CashTopRow {
  id: string;
  kind: CashTopKind;
  /** Mã hóa đơn / khoản chi; yêu cầu chi → nội dung khoản chi. */
  code: string;
  /** Hợp đồng · khách / nhà cung cấp · nội dung / dự án · nhãn. */
  label: string | null;
  dueYmd: Ymd | null;
  daysOverdue: number;
  overdue: boolean;
  amount: number;
  /** Bản ghi gốc; null = không mở được. */
  href: string | null;
}

export const TOP_LIMIT = 5;

/** Quá hạn lên trước, rồi số tiền giảm dần; cùng số → hạn sớm trước (không hạn cuối), rồi theo mã. */
export function compareTop(a: CashTopRow, b: CashTopRow): number {
  return (
    Number(b.overdue) - Number(a.overdue) ||
    b.amount - a.amount ||
    (a.dueYmd ?? "9999-99-99").localeCompare(b.dueYmd ?? "9999-99-99") ||
    a.code.localeCompare(b.code) ||
    a.id.localeCompare(b.id)
  );
}

const pickTop = (rows: CashTopRow[], limit: number) => rows.filter((r) => r.amount > 0).sort(compareTop).slice(0, limit);

const agingTop = (r: AgingRow, kind: CashTopKind, href: string | null): CashTopRow => ({
  id: r.id,
  kind,
  code: r.code,
  label: r.label,
  dueYmd: r.dueDate,
  daysOverdue: r.daysOverdue,
  overdue: r.daysOverdue > 0,
  amount: r.outstanding,
  href,
});

/** Top cần thu = hóa đơn chưa thu (dòng AR), mở hóa đơn gốc. */
export function topCollect(ar: readonly AgingRow[], limit = TOP_LIMIT): CashTopRow[] {
  return pickTop(
    ar.map((r) => agingTop(r, "INVOICE", `/finance/invoices/${r.id}`)),
    limit,
  );
}

/** Link khoản chi gốc: gắn hợp đồng → trang hợp đồng; không → form khoản chi ở Finance (?edit= — như link ở khối Chưa phân loại của P&L). */
export function expenseHref(expenseId: string, contractId: string | null): string {
  return contractId ? `/finance/contracts/${contractId}` : `/finance?tab=expense&sub=expenses&edit=${encodeURIComponent(expenseId)}`;
}

/**
 * Top cần chi = khoản chi chưa trả (dòng AP; `contractOf` = hợp đồng của khoản chi) + yêu cầu chi "Được chi" của các ngân sách đã duyệt trong
 * kỳ (yêu cầu chi không có hạn → không quá hạn; mở tab Kế hoạch & ngân sách của Nhãn).
 */
export function topPay(
  ap: readonly AgingRow[],
  contractOf: Readonly<Record<string, string | null>>,
  budgets: readonly OpsBudgetFact[],
  limit = TOP_LIMIT,
): CashTopRow[] {
  const rows: CashTopRow[] = ap.map((r) => agingTop(r, "EXPENSE", expenseHref(r.id, contractOf[r.id] ?? null)));
  for (const b of budgets) {
    if (b.status !== "APPROVED") continue;
    for (const s of b.spends) {
      if (s.result !== "APPROVED") continue;
      rows.push({
        id: s.id,
        kind: "SPEND",
        code: s.item,
        label: [b.projectName, b.brandName].filter(Boolean).join(" · ") || null,
        dueYmd: null,
        daysOverdue: 0,
        overdue: false,
        amount: s.amount,
        href: b.href,
      });
    }
  }
  return pickTop(rows, limit);
}

// ---------- Ngân sách duyệt so với Đã chi ----------

export interface CashBudgetPoint {
  month: string;
  budget: number;
  spent: number;
}

/**
 * Mỗi tháng của kỳ: Ngân sách duyệt = hạn mức các ngân sách (đã duyệt, trong phạm vi 2 thẻ) có kỳ = tháng đó; Đã chi = yêu cầu "Được chi" của
 * các ngân sách đó. Cộng các tháng = 2 thẻ Ngân sách / Đã chi. Truyền vào đúng danh sách budgetsInScope của 2 thẻ.
 */
export function buildBudgetMonthly(budgets: readonly OpsBudgetFact[], months: readonly string[]): CashBudgetPoint[] {
  const by = new Map(months.map((m) => [m, { budget: 0, spent: 0 }]));
  for (const b of budgets) {
    const p = by.get(b.period);
    if (!p) continue;
    p.budget += b.amountLimit;
    p.spent += b.spends.reduce((s, x) => (x.result === "APPROVED" ? s + x.amount : s), 0);
  }
  return months.map((month) => ({ month, ...by.get(month)! }));
}

/** Khối có số để vẽ không (mọi điểm = 0 → "Chưa có dữ liệu"). */
export const hasAnyValue = (points: readonly object[]): boolean =>
  points.some((p) => Object.values(p).some((v) => typeof v === "number" && v !== 0));

// ---------- OGS-361: Công nợ theo khách · Chờ xử lý (ghép từ cùng dòng AR & AP — không thêm cách tính tiền) ----------

/** Khách của 1 hóa đơn (đúng luật khách của khối E Tab 1). */
export interface CashCustomerRef {
  id: string;
  name: string;
}

/** Trang AR & AP của Finance; `clientId` = dùng đúng tham số lọc Client sẵn có của Finance (?client=). */
export function arapHref(clientId: string | null = null): string {
  const q = new URLSearchParams({ tab: "arap" });
  if (clientId) q.set("client", clientId);
  return `/finance?${q.toString()}`;
}

export type CashClientStatus = "REVIEW" | "WATCH";

export interface CashClientDebtRow {
  customerId: string;
  name: string;
  /** Đã thu trong kỳ của khách ở khối E (khách không có dòng ở E → 0); null = khối E lỗi. */
  received: number | null;
  /** Tổng còn nợ của các hóa đơn của khách (tới hôm nay). */
  receivable: number;
  /** Phần quá hạn (mọi khoảng trừ "Chưa đến hạn"). */
  overdue: number;
  /** Có quá hạn → Cần rà; còn lại → Theo dõi. */
  status: CashClientStatus;
  href: string;
}

export interface CashClientDebt {
  rows: CashClientDebtRow[];
  /** Số khách đang còn nợ (trước khi lấy Top). */
  customerCount: number;
  /** Còn phải thu của hóa đơn chưa gắn khách (không vào bảng, ghi chú riêng). */
  unassigned: number;
}

export const CLIENT_DEBT_LIMIT = 5;

/**
 * Gom dòng phải thu (AR Finance) theo khách: Còn phải thu = tổng còn nợ, Quá hạn = phần còn nợ của hóa đơn đã quá hạn. Lấy `limit` khách:
 * khách có quá hạn trước, rồi Còn phải thu giảm dần (rồi theo tên). `received` = Đã thu trong kỳ theo khách của khối E (null = E lỗi).
 */
export function buildClientDebt(
  ar: readonly AgingRow[],
  customerOf: Readonly<Record<string, CashCustomerRef | null>>,
  received: Readonly<Record<string, number>> | null,
  limit = CLIENT_DEBT_LIMIT,
): CashClientDebt {
  const by = new Map<string, { name: string; receivable: number; overdue: number }>();
  let unassigned = 0;
  for (const r of ar) {
    if (r.outstanding <= 0) continue;
    const c = customerOf[r.id] ?? null;
    if (!c) {
      unassigned += r.outstanding;
      continue;
    }
    const row = by.get(c.id) ?? { name: c.name, receivable: 0, overdue: 0 };
    row.receivable += r.outstanding;
    if (r.daysOverdue > 0) row.overdue += r.outstanding;
    by.set(c.id, row);
  }
  const rows: CashClientDebtRow[] = [...by.entries()].map(([customerId, r]) => ({
    customerId,
    name: r.name,
    received: received ? (received[customerId] ?? 0) : null,
    receivable: r.receivable,
    overdue: r.overdue,
    status: r.overdue > 0 ? "REVIEW" : "WATCH",
    href: arapHref(customerId),
  }));
  rows.sort(
    (a, b) =>
      Number(b.overdue > 0) - Number(a.overdue > 0) ||
      b.receivable - a.receivable ||
      a.name.localeCompare(b.name, "vi") ||
      a.customerId.localeCompare(b.customerId),
  );
  return { rows: rows.slice(0, limit), customerCount: rows.length, unassigned };
}

export type CashPendingKind = "COLLECT" | "PAY";

export interface CashPendingRow {
  id: string;
  kind: CashPendingKind;
  code: string;
  label: string | null;
  amount: number;
  dueYmd: Ymd | null;
  /** overdue = đã quá hạn (chấm đỏ); soon = đến hạn trong `soonDays` ngày tới, kể cả hôm nay (chấm vàng). */
  tone: "overdue" | "soon";
  /** overdue → số ngày quá hạn; soon → số ngày còn tới hạn (0 = hôm nay). */
  days: number;
  href: string;
}

export const PENDING_LIMIT = 6;
export const PENDING_SOON_DAYS = 7;

/**
 * Chờ xử lý: hóa đơn phải thu (AR) và khoản chi chưa trả (AP) đã quá hạn hoặc đến hạn trong `soonDays` ngày tới. Quá hạn lên trước (quá hạn
 * lâu trước), rồi sắp hạn (hạn gần trước); cùng mức → số tiền lớn trước. Tối đa `limit` dòng. Link = bản ghi gốc như Top 5.
 */
export function buildPending(
  ar: readonly AgingRow[],
  ap: readonly AgingRow[],
  contractOf: Readonly<Record<string, string | null>>,
  limit = PENDING_LIMIT,
  soonDays = PENDING_SOON_DAYS,
): CashPendingRow[] {
  const rows: CashPendingRow[] = [];
  const add = (r: AgingRow, kind: CashPendingKind) => {
    if (r.outstanding <= 0) return;
    const overdue = r.daysOverdue > 0;
    const soon = !overdue && r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= soonDays;
    if (!overdue && !soon) return;
    rows.push({
      id: r.id,
      kind,
      code: r.code,
      label: r.label,
      amount: r.outstanding,
      dueYmd: r.dueDate,
      tone: overdue ? "overdue" : "soon",
      days: overdue ? r.daysOverdue : (r.daysLeft ?? 0),
      href: kind === "COLLECT" ? `/finance/invoices/${r.id}` : expenseHref(r.id, contractOf[r.id] ?? null),
    });
  };
  for (const r of ar) add(r, "COLLECT");
  for (const r of ap) add(r, "PAY");
  rows.sort(
    (a, b) =>
      Number(b.tone === "overdue") - Number(a.tone === "overdue") ||
      (a.tone === "overdue" ? b.days - a.days : a.days - b.days) ||
      b.amount - a.amount ||
      a.code.localeCompare(b.code) ||
      a.id.localeCompare(b.id),
  );
  return rows.slice(0, limit);
}

/** Độ dài thanh ngang (0–1) theo mục lớn nhất; mọi mục = 0 → 0. */
export function barRatio(value: number, max: number): number {
  return max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
}
