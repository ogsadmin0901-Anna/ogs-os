import { countsAsRevenue } from "@/lib/finance/finance-catalog";
import { fmt, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";
import { vnParts } from "@/lib/vn-time";
import { COMPANY_START_MONTH, COMPANY_START_YEAR, clampStartYear, isSelectableYear } from "@/lib/company-start";

// Báo cáo Doanh thu / Chi phí / Lợi nhuận — Kế hoạch vs Thực tế (OGS-85, spec mục 6–7). THUẦN (không DB, không giờ hệ thống — "bây giờ"
// do người gọi truyền vào). Đọc DB: pnl-queries.ts. Test: pnl-model.test.ts.
//
// Cách tính (số trước VAT, ngày theo lịch VN — cột @db.Date). Dòng theo Mockup / sheet 08 (OGS-250, Anna chốt 24/12 17:59):
//  - DOANH THU DỊCH VỤ = tổng hóa đơn loại Doanh thu có ngày hóa đơn trong kỳ (không gồm Đặt cọc, Thu hộ).
//  - Khoản chi (chỉ Sub-category Ghi P&L) xếp dòng theo Category — pnlLineOfExpense: Chi phí trực tiếp · Chi phí nhân sự · Chi phí bán hàng ·
//    Chi phí G&A. Khoản chi cũ chưa có Category: gắn hợp đồng → trực tiếp, còn lại → G&A.
//  - LÃI GỘP = DT − trực tiếp; Biên lãi gộp % = Lãi gộp / DT × 100 (DT = 0 → "—"); EBITDA = Lãi gộp − nhân sự − bán hàng − G&A;
//    PBT = EBITDA − D&A; NPAT = PBT − Thuế TNDN. D&A, Thuế TNDN: OS chưa có nguồn số → 0 (đợt sheet 08).
//  - Kế hoạch theo lineKey (REVENUE · COGS · STAFF · SALES · GA · DA · CIT) từng tháng; quý / năm chỉ cộng khi ĐỦ mọi tháng, thiếu →
//    "Chưa có". Dòng tổng KH chỉ khi đủ dòng thành phần. Lọc khách / dự án / dịch vụ / kênh → KH "Chưa có" mọi dòng.
//  - Chênh lệch = TT − KH; % đạt = TT / KH × 100. KH "Chưa có" → 2 ô trống; KH = 0 → % đạt "—".
//  - Lọc Cost Center → chỉ 4 dòng chi phí từ khoản chi có số Thực tế (của CC đó), các ô khác "—".

// ---------- Kỳ ----------

export type PeriodKind = "month" | "quarter" | "year";

export interface PnlPeriod {
  kind: PeriodKind;
  /** "2026-10" | "2026-Q4" | "2026". */
  key: string;
  /** Các tháng "YYYY-MM" của kỳ, tăng dần. */
  months: string[];
  /** Ngày đầu kỳ "YYYY-MM-DD". */
  from: string;
  /** Ngày đầu kỳ SAU "YYYY-MM-DD" (lọc < ngày này). */
  toExclusive: string;
}

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;
const QUARTER_KEY = /^(\d{4})-Q([1-4])$/;
const YEAR_KEY = /^(\d{4})$/;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

const pad2 = (n: number) => String(n).padStart(2, "0");
const monthKey = (year: number, month1: number) => `${year}-${pad2(month1)}`;

function nextMonthStart(year: number, month1: number): string {
  return month1 === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month1 + 1)}-01`;
}

function buildPeriod(kind: PeriodKind, key: string, year: number, firstMonth: number, count: number): PnlPeriod {
  const months = Array.from({ length: count }, (_, i) => monthKey(year, firstMonth + i));
  const lastMonth = firstMonth + count - 1;
  return { kind, key, months, from: `${monthKey(year, firstMonth)}-01`, toExclusive: nextMonthStart(year, lastMonth) };
}

/** Kỳ của tháng hiện tại (giờ VN). */
export function currentMonthPeriod(now: Date): PnlPeriod {
  const p = vnParts(now);
  return buildPeriod("month", monthKey(p.year, p.month), p.year, p.month, 1);
}

/** "2026-10" / "2026-Q4" / "2026" → kỳ; lạ / thiếu → null. */
export function parsePeriodKey(value: unknown): PnlPeriod | null {
  if (typeof value !== "string") return null;
  let m = MONTH_KEY.exec(value);
  if (m) {
    const y = Number(m[1]);
    return y < MIN_YEAR || y > MAX_YEAR ? null : buildPeriod("month", value, y, Number(m[2]), 1);
  }
  m = QUARTER_KEY.exec(value);
  if (m) {
    const y = Number(m[1]);
    const q = Number(m[2]);
    return y < MIN_YEAR || y > MAX_YEAR ? null : buildPeriod("quarter", value, y, (q - 1) * 3 + 1, 3);
  }
  m = YEAR_KEY.exec(value);
  if (m) {
    const y = Number(m[1]);
    return y < MIN_YEAR || y > MAX_YEAR ? null : buildPeriod("year", value, y, 1, 12);
  }
  return null;
}

/** Kỳ đầu tiên hợp lệ của mỗi loại (OGS-286 — OGS thành lập 2026): 01/2026 · Quý 1/2026 · 2026. */
export function firstPeriodKey(kind: PeriodKind): string {
  return kind === "month" ? COMPANY_START_MONTH : kind === "quarter" ? `${COMPANY_START_YEAR}-Q1` : String(COMPANY_START_YEAR);
}

/** ?period= → kỳ; lạ / thiếu → tháng hiện tại; kỳ trước 2026 (link cũ) → kỳ đầu tiên hợp lệ cùng loại (OGS-286). */
export function parsePnlPeriod(value: unknown, now: Date): PnlPeriod {
  const p = parsePeriodKey(value) ?? currentMonthPeriod(now);
  return Number(p.months[0].slice(0, 4)) < COMPANY_START_YEAR ? parsePeriodKey(firstPeriodKey(p.kind))! : p;
}

/** Kỳ mặc định khi đổi loại kỳ: kỳ chứa tháng đầu của kỳ đang chọn. */
export function periodKeyOfKind(kind: PeriodKind, current: PnlPeriod): string {
  const [y, m] = current.months[0].split("-").map(Number);
  if (kind === "month") return monthKey(y, m);
  if (kind === "quarter") return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
  return String(y);
}

/**
 * Danh sách kỳ để chọn: từ năm hiện tại − 2 (không trước 2026 — OGS-286) đến năm hiện tại + 1, mới nhất trước. Kỳ đang chọn ngoài
 * khoảng vẫn được thêm, trừ kỳ trước 2026.
 */
export function periodChoices(kind: PeriodKind, now: Date, selected?: string): string[] {
  const y = vnParts(now).year;
  const out: string[] = [];
  for (let year = y + 1; year >= clampStartYear(y - 2); year--) {
    if (kind === "year") out.push(String(year));
    else if (kind === "quarter") for (let q = 4; q >= 1; q--) out.push(`${year}-Q${q}`);
    else for (let m = 12; m >= 1; m--) out.push(monthKey(year, m));
  }
  const sel = selected ? parsePeriodKey(selected) : null;
  if (selected && sel?.kind === kind && isSelectableYear(Number(sel.months[0].slice(0, 4))) && !out.includes(selected)) out.unshift(selected);
  return out;
}

/** "2026-10" → "10/2026" (VI) / "Oct 2026" (EN); "2026-Q4" → "Quý 4/2026" / "Q4 2026"; "2026" → "2026". */
export function periodLabel(key: string, locale: FinLocale, t: Pick<FinMessages, "quarterPrefix">): string {
  const p = parsePeriodKey(key);
  if (!p) return key;
  const [y, m] = p.months[0].split("-");
  if (p.kind === "month") {
    if (locale === "en") return new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    return `${m}/${y}`;
  }
  if (p.kind === "quarter") {
    const q = key.slice(-1);
    return locale === "en" ? `${t.quarterPrefix}${q} ${y}` : `${t.quarterPrefix} ${q}/${y}`;
  }
  return y;
}

// ---------- Bộ lọc ----------

export interface PnlFilters {
  customerId: string | null;
  projectId: string | null;
  serviceId: string | null;
  /**
   * Tên Nguồn lead của khách gắn với dự án của hợp đồng (OGS-129 — thay bộ lọc Kênh Direct / PMAX). Lọc theo TÊN vì danh mục
   * Nguồn lead nằm riêng từng space CRM: chọn "PMAX" = mọi nguồn tên PMAX ở mọi space.
   */
  leadSource: string | null;
  /** Mã Cost Center (vd "CC01"). */
  cc: string | null;
  /**
   * OGS-201: Client / Brand của bộ lọc chung /finance V6.3 (?client= / ?brand=) — id hoặc "none" (Không gắn), suy qua dự án của hợp đồng
   * (finance-scope.ts contractScope). Trên khung 9 tab, ô Client thay ô Khách riêng của tab này.
   */
  client: string | null;
  brand: string | null;
}

export const EMPTY_FILTERS: PnlFilters = { customerId: null, projectId: null, serviceId: null, leadSource: null, cc: null, client: null, brand: null };

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const CC_RE = /^[A-Z0-9]{1,10}$/;

const pickId = (v: unknown) => (typeof v === "string" && ID_RE.test(v) ? v : null);
/** Tên Nguồn lead tối đa 100 ký tự (như danh mục), không ký tự điều khiển. */
const pickName = (v: unknown) => {
  if (typeof v !== "string") return null;
  const name = v.trim();
  return name && name.length <= 100 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
};

/** Query string → bộ lọc; giá trị lạ bị bỏ (coi như không lọc). */
export function parsePnlFilters(params: Record<string, unknown>): PnlFilters {
  const cc = params.cc;
  return {
    customerId: pickId(params.customer),
    projectId: pickId(params.project),
    serviceId: pickId(params.service),
    leadSource: pickName(params.source),
    cc: typeof cc === "string" && CC_RE.test(cc) ? cc : null,
    client: pickId(params.client),
    brand: pickId(params.brand),
  };
}

/** Bộ lọc theo hợp đồng (khách / dự án / dịch vụ / nguồn lead / Client / Brand). */
export function hasContractFilter(f: PnlFilters): boolean {
  return !!(f.customerId || f.projectId || f.serviceId || f.leadSource || f.client || f.brand);
}

export function hasAnyFilter(f: PnlFilters): boolean {
  return hasContractFilter(f) || !!f.cc;
}

/** Kỳ + bộ lọc → query string (không có "?"), bỏ ô trống. Dùng cho link trang và route xuất file. */
export function pnlQuery(periodKey: string, f: PnlFilters, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  q.set("period", periodKey);
  if (f.customerId) q.set("customer", f.customerId);
  if (f.projectId) q.set("project", f.projectId);
  if (f.serviceId) q.set("service", f.serviceId);
  if (f.leadSource) q.set("source", f.leadSource);
  if (f.cc) q.set("cc", f.cc);
  if (f.client) q.set("client", f.client);
  if (f.brand) q.set("brand", f.brand);
  return q.toString();
}

// ---------- Ô của bảng ----------

/** num = có số; missing = "Chưa có"; na = "—"; blank = để trống. */
export type PnlCell = { t: "num"; v: number } | { t: "missing" } | { t: "na" } | { t: "blank" };

const num = (v: number): PnlCell => ({ t: "num", v });
const MISSING: PnlCell = { t: "missing" };
const NA: PnlCell = { t: "na" };
const BLANK: PnlCell = { t: "blank" };

/**
 * OGS-250 (Anna chốt 24/12 17:59): dòng ĐÚNG thứ tự Mockup / sheet 08 — DOANH THU DỊCH VỤ · Chi phí trực tiếp · LÃI GỘP (+ Biên lãi gộp %)
 * · Chi phí nhân sự (không gồm delivery) · Chi phí bán hàng · Chi phí G&A · EBITDA · Khấu hao (D&A) · PBT · Thuế TNDN · NPAT.
 * Bỏ dòng CC01–CC04 và "Chi phí chưa phân loại" (chi tiết CC / Sub-category để ở tab P&L đầy đủ sheet 08 — đợt sau).
 */
export const PNL_ROW_KEYS = ["REVENUE", "COGS", "GROSS", "MARGIN", "STAFF", "SALES", "GA", "EBITDA", "DA", "PBT", "CIT", "NPAT"] as const;
export type PnlRowKey = (typeof PNL_ROW_KEYS)[number];

/** Dòng in đậm (dòng tổng, in hoa) như Mockup. */
export const PNL_STRONG_ROWS: ReadonlySet<PnlRowKey> = new Set<PnlRowKey>(["REVENUE", "GROSS", "EBITDA", "PBT", "NPAT"]);

/** Dòng chi phí (Chênh lệch dương là xấu). */
const COST_ROWS: ReadonlySet<PnlRowKey> = new Set<PnlRowKey>(["COGS", "STAFF", "SALES", "GA", "DA", "CIT"]);

export interface PnlRow {
  key: PnlRowKey;
  /** money = VND; percent = Biên gộp % (Chênh lệch tính theo điểm %). */
  unit: "money" | "percent";
  /** true = dòng chi phí (Chênh lệch dương là xấu). */
  cost: boolean;
  plan: PnlCell;
  actual: PnlCell;
  diff: PnlCell;
  pct: PnlCell;
}

/** Chênh lệch + % đạt từ KH / TT. */
export function variance(plan: PnlCell, actual: PnlCell): { diff: PnlCell; pct: PnlCell } {
  if (plan.t === "missing" || plan.t === "blank") return { diff: BLANK, pct: BLANK };
  if (plan.t !== "num" || actual.t !== "num") return { diff: NA, pct: NA };
  return { diff: num(actual.v - plan.v), pct: plan.v === 0 ? NA : num((actual.v / plan.v) * 100) };
}

/** Biên gộp % = Lãi gộp / Doanh thu × 100; thiếu số → "Chưa có"; DT = 0 → "—". */
export function marginCell(gross: PnlCell, revenue: PnlCell): PnlCell {
  if (gross.t !== "num" || revenue.t !== "num") return gross.t === "missing" || revenue.t === "missing" ? MISSING : NA;
  return revenue.v === 0 ? NA : num((gross.v / revenue.v) * 100);
}

// ---------- Dữ liệu vào ----------

export interface PnlInvoiceFact {
  amountExVat: number;
  /** OGS-182: Loại doanh thu — chỉ "REVENUE" cộng vào Doanh thu; Đặt cọc / Thu hộ (TK 3388) bỏ qua (countsAsRevenue). */
  revenueType: string;
}

export interface PnlExpenseFact {
  amountExVat: number;
  /** Có gắn hợp đồng (khoản chi cũ chưa có Category → Chi phí trực tiếp). */
  hasContract: boolean;
  /** Mã CC; null = thiếu CC. Chỉ dùng cho bộ lọc Trung tâm chi phí. */
  ccCode: string | null;
  /** OGS-203: Category theo file FO (fincat_cogs | fincat_ga | fincat_payroll | fincat_sales); null = khoản chi cũ. */
  categoryId: string | null;
}

export interface PnlPlanFact {
  month: string;
  lineKey: string;
  amount: number;
}

export const PLAN_REVENUE = "REVENUE";
export const PLAN_COGS = "COGS";
/** Dòng KH (lineKey) của các dòng chi phí mới — KH cũ theo CC (CC:<mã>) không còn dòng tương ứng. */
export const PLAN_COST_KEYS = ["COGS", "STAFF", "SALES", "GA", "DA", "CIT"] as const;

/** Dòng chi phí có số từ khoản chi. */
export type PnlExpenseLine = "COGS" | "STAFF" | "SALES" | "GA";
const EXPENSE_LINES: ReadonlySet<PnlRowKey> = new Set<PnlRowKey>(["COGS", "STAFF", "SALES", "GA"]);

/**
 * Khoản chi → dòng P&L theo Category (file FO): COGS/Direct Cost → Chi phí trực tiếp; Payroll → Chi phí nhân sự; Sales & Marketing →
 * Chi phí bán hàng; G&A → Chi phí G&A. Khoản chi cũ chưa có Category: gắn hợp đồng → Chi phí trực tiếp, còn lại → Chi phí G&A.
 * (Sub-category "Ghi P&L = Không" đã bị loại trước ở DB — PNL_EXPENSE_WHERE.)
 */
export function pnlLineOfExpense(e: Pick<PnlExpenseFact, "hasContract" | "categoryId">): PnlExpenseLine {
  switch (e.categoryId) {
    case "fincat_cogs":
      return "COGS";
    case "fincat_payroll":
      return "STAFF";
    case "fincat_sales":
      return "SALES";
    case "fincat_ga":
      return "GA";
    default:
      return e.hasContract ? "COGS" : "GA";
  }
}

export interface PnlActuals {
  revenue: number;
  /** Chi phí trực tiếp. */
  cogs: number;
  /** Chi phí nhân sự (không gồm delivery). Lương từ HR (kỳ Paid) cộng vào ở đợt sheet 08. */
  staff: number;
  sales: number;
  ga: number;
  /** Khấu hao (D&A) — OS chưa có nguồn số → 0. */
  da: number;
  /** Thuế TNDN — OS chưa có nguồn số → 0. */
  cit: number;
  /** Tổng mọi khoản chi đã xếp vào báo cáo (trực tiếp + nhân sự + bán hàng + G&A). */
  expenseTotal: number;
}

export function actualsOf(invoices: readonly PnlInvoiceFact[], expenses: readonly PnlExpenseFact[]): PnlActuals {
  const sum: Record<PnlExpenseLine, number> = { COGS: 0, STAFF: 0, SALES: 0, GA: 0 };
  for (const e of expenses) sum[pnlLineOfExpense(e)] += e.amountExVat;
  return {
    revenue: invoices.reduce((s, i) => (countsAsRevenue(i.revenueType) ? s + i.amountExVat : s), 0),
    cogs: sum.COGS,
    staff: sum.STAFF,
    sales: sum.SALES,
    ga: sum.GA,
    da: 0,
    cit: 0,
    expenseTotal: sum.COGS + sum.STAFF + sum.SALES + sum.GA,
  };
}

/** Số KH của 1 lineKey trong kỳ: cộng các tháng, thiếu tháng nào → "Chưa có". */
export function planOf(lineKey: string, months: readonly string[], plan: readonly PnlPlanFact[]): PnlCell {
  let sum = 0;
  for (const m of months) {
    const line = plan.find((p) => p.month === m && p.lineKey === lineKey);
    if (!line) return MISSING;
    sum += line.amount;
  }
  return num(sum);
}

export interface PnlReportInput {
  period: PnlPeriod;
  filters: PnlFilters;
  invoices: readonly PnlInvoiceFact[];
  expenses: readonly PnlExpenseFact[];
  plan: readonly PnlPlanFact[];
}

export interface PnlReport {
  rows: PnlRow[];
  /** Kỳ (trong phạm vi lọc) không có hóa đơn và khoản chi nào. */
  empty: boolean;
  actuals: PnlActuals;
}

/** a − b − …; thiếu ô nào → "Chưa có" (KH chỉ có khi đủ dòng thành phần). */
function minus(first: PnlCell, ...rest: PnlCell[]): PnlCell {
  const all = [first, ...rest];
  if (all.some((c) => c.t !== "num")) return MISSING;
  return num(all.reduce((s, c, i) => (c.t !== "num" ? s : i === 0 ? c.v : s - c.v), 0));
}

export function buildPnlReport(input: PnlReportInput): PnlReport {
  const { period, filters } = input;
  const ccFilter = filters.cc;
  // Lọc Cost Center: dòng chi phí chỉ tính khoản chi của CC đó; các dòng khác "—".
  const expenses = ccFilter ? input.expenses.filter((e) => e.ccCode === ccFilter) : input.expenses;
  const a = actualsOf(input.invoices, expenses);
  const contractFilter = hasContractFilter(filters);

  const plan = (lineKey: string): PnlCell => (contractFilter ? MISSING : planOf(lineKey, period.months, input.plan));
  const p = {
    REVENUE: plan(PLAN_REVENUE),
    COGS: plan("COGS"),
    STAFF: plan("STAFF"),
    SALES: plan("SALES"),
    GA: plan("GA"),
    DA: plan("DA"),
    CIT: plan("CIT"),
  };
  const pGross = minus(p.REVENUE, p.COGS);
  const pEbitda = minus(pGross, p.STAFF, p.SALES, p.GA);
  const pPbt = minus(pEbitda, p.DA);
  const pNpat = minus(pPbt, p.CIT);

  const aGross = a.revenue - a.cogs;
  const aEbitda = aGross - a.staff - a.sales - a.ga;
  const aPbt = aEbitda - a.da;
  const aNpat = aPbt - a.cit;

  const row = (key: PnlRowKey, planCell: PnlCell, actual: PnlCell): PnlRow => {
    const cost = COST_ROWS.has(key);
    // Lọc CC: chỉ 4 dòng chi phí từ khoản chi có số Thực tế; KH không có theo CC → "—"; các dòng khác "—".
    const masked = !!ccFilter && !EXPENSE_LINES.has(key);
    const pc = ccFilter ? NA : planCell;
    const t = masked ? NA : actual;
    const v = masked ? { diff: NA, pct: NA } : variance(pc, t);
    return { key, unit: key === "MARGIN" ? "percent" : "money", cost, plan: pc, actual: t, ...v };
  };

  const rows: PnlRow[] = [
    row("REVENUE", p.REVENUE, num(a.revenue)),
    row("COGS", p.COGS, num(a.cogs)),
    row("GROSS", pGross, num(aGross)),
    row("MARGIN", marginCell(pGross, p.REVENUE), marginCell(num(aGross), num(a.revenue))),
    row("STAFF", p.STAFF, num(a.staff)),
    row("SALES", p.SALES, num(a.sales)),
    row("GA", p.GA, num(a.ga)),
    row("EBITDA", pEbitda, num(aEbitda)),
    row("DA", p.DA, num(a.da)),
    row("PBT", pPbt, num(aPbt)),
    row("CIT", p.CIT, num(a.cit)),
    row("NPAT", pNpat, num(aNpat)),
  ];
  return { rows, empty: input.invoices.length === 0 && input.expenses.length === 0, actuals: a };
}

// ---------- Kiểm tổng ----------

export interface PnlCheckLine {
  report: number;
  source: number;
  /** report − source. */
  diff: number;
  ok: boolean;
}

export interface PnlCheck {
  revenue: PnlCheckLine;
  expense: PnlCheckLine;
}

const checkLine = (report: number, source: number): PnlCheckLine => ({ report, source, diff: report - source, ok: report === source });

/** So số báo cáo với tổng đọc thẳng (không join) từ hóa đơn / khoản chi trong kỳ. */
export function checkTotals(actuals: PnlActuals, invoiceTotal: number, expenseTotal: number): PnlCheck {
  return { revenue: checkLine(actuals.revenue, invoiceTotal), expense: checkLine(actuals.expenseTotal, expenseTotal) };
}

// ---------- Dữ liệu cho màn hình (pnl-queries.ts trả về) ----------

export interface UnclassifiedExpense {
  id: string;
  code: string;
  date: string;
  amountExVat: number;
}

export interface UnclassifiedInvoice {
  id: string;
  code: string;
  /** OGS-203: hóa đơn "Không gắn" hợp đồng → null. */
  contractId: string | null;
  contractCode: string | null;
  amountExVat: number;
}

export interface PnlFilterOptions {
  customers: { value: string; label: string }[];
  projects: { value: string; label: string }[];
  services: { value: string; label: string }[];
  leadSources: { value: string; label: string }[];
  costCenters: { value: string; label: string }[];
}

export interface PnlView {
  periodKey: string;
  filters: PnlFilters;
  report: PnlReport;
  /** null khi đang lọc (kiểm tổng chỉ chạy khi không lọc). */
  check: PnlCheck | null;
  unclassified: {
    expenses: UnclassifiedExpense[];
    expenseCount: number;
    invoices: UnclassifiedInvoice[];
    invoiceCount: number;
  };
  options: PnlFilterOptions;
}

// ---------- Hiển thị / xuất file ----------

export function rowLabel(key: PnlRowKey, t: FinMessages): string {
  return t.rows[key];
}

function numberLocale(locale: FinLocale): string {
  return locale === "en" ? "en-US" : "vi-VN";
}

/** Chữ hiển thị của 1 ô. `signed` = thêm dấu + cho số dương (cột Chênh lệch). */
export function formatCell(cell: PnlCell, unit: "money" | "percent", locale: FinLocale, t: FinMessages, opts: { signed?: boolean; points?: boolean } = {}): string {
  if (cell.t === "missing") return t.missing;
  if (cell.t === "na") return "—";
  if (cell.t === "blank") return "";
  const v = unit === "percent" ? Math.round(cell.v * 10) / 10 : Math.round(cell.v);
  const text = v.toLocaleString(numberLocale(locale), { maximumFractionDigits: unit === "percent" ? 1 : 0 });
  const sign = opts.signed && v > 0 ? "+" : "";
  if (unit === "percent") return opts.points ? `${sign}${text} ${t.points}` : `${sign}${text}%`;
  return `${sign}${text}`;
}

/** Ô xuất file: số giữ nguyên số (tiền làm tròn đồng, % 1 số lẻ); "Chưa có" / "—" / trống giữ chữ. */
export function exportCell(cell: PnlCell, unit: "money" | "percent", t: FinMessages): string | number {
  if (cell.t === "num") return unit === "percent" ? Math.round(cell.v * 10) / 10 : Math.round(cell.v);
  return cell.t === "missing" ? t.missing : cell.t === "na" ? "—" : "";
}

/** Bảng xuất file = đúng các dòng / cột đang hiện trên màn hình. */
export function pnlExportMatrix(report: PnlReport, t: FinMessages): (string | number)[][] {
  const header = [t.cols.line, t.cols.plan, t.cols.actual, t.cols.diff, t.cols.pct];
  return [
    header,
    ...report.rows.map((r) => [rowLabel(r.key, t), exportCell(r.plan, r.unit, t), exportCell(r.actual, r.unit, t), exportCell(r.diff, r.unit, t), exportCell(r.pct, "percent", t)]),
  ];
}

/** CSV (RFC 4180, dấu phẩy, xuống dòng CRLF, có BOM để Excel đọc đúng UTF-8). Ô chữ bắt đầu = + - @ được thêm ' (chặn công thức). */
export function toCsv(matrix: readonly (readonly (string | number)[])[]): string {
  const esc = (c: string | number) => {
    if (typeof c === "number") return String(c);
    const s = /^[=+\-@]/.test(c) && c !== "—" ? `'${c}` : c;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${matrix.map((r) => r.map(esc).join(",")).join("\r\n")}\r\n`;
}

/** Tên file xuất: "bao-cao-dt-cp-ln_2026-10.csv". */
export function exportFileName(periodKey: string, format: "csv" | "xlsx"): string {
  return `bao-cao-dt-cp-ln_${periodKey}.${format}`;
}

/** Mô tả bộ lọc đang chọn cho file Excel (sheet "Bộ lọc"). */
export function describeFilters(
  periodText: string,
  labels: {
    customer?: string | null;
    project?: string | null;
    service?: string | null;
    leadSource?: string | null;
    cc?: string | null;
    /** OGS-201: Client / Brand của bộ lọc chung (đã đổi "none" thành chữ "Không gắn"). */
    client?: string | null;
    brand?: string | null;
  },
  t: FinMessages,
): (string | number)[][] {
  return [
    [t.periodLabel, periodText],
    [t.filters.client, labels.client ?? t.filters.all],
    [t.filters.brand, labels.brand ?? t.filters.all],
    [t.filters.customer, labels.customer ?? t.filters.all],
    [t.filters.project, labels.project ?? t.filters.all],
    [t.filters.service, labels.service ?? t.filters.all],
    [t.filters.leadSource, labels.leadSource ?? t.filters.all],
    [t.filters.cc, labels.cc ?? t.filters.all],
  ];
}

export { fmt };
