import { countsAsRevenue, INVESTMENT_ACCOUNT_CODE } from "@/lib/finance/finance-catalog";
import { fmt, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";
import { vnParts } from "@/lib/vn-time";
import { COMPANY_START_MONTH, COMPANY_START_YEAR, clampStartYear, isSelectableYear } from "@/lib/company-start";
import type { PeriodChecklist } from "@/lib/finance/period-close-model";
import { isPrepaidPlan, prepaidRangeText } from "@/lib/finance/prepaid-model";

// Báo cáo Doanh thu / Chi phí / Lợi nhuận — Kế hoạch vs Thực tế (OGS-85, spec mục 6–7). THUẦN (không DB, không giờ hệ thống — "bây giờ"
// do người gọi truyền vào). Đọc DB: pnl-queries.ts. Test: pnl-model.test.ts.
//
// Cách tính (số trước VAT, ngày theo lịch VN — cột @db.Date). Dòng theo Mockup / sheet 08 (OGS-250, Anna chốt 24/12 17:59):
//  - DOANH THU DỊCH VỤ = tổng hóa đơn loại Doanh thu có ngày ghi nhận trong kỳ (D1 OGS-401: trống thì ngày hóa đơn — revenueDateWhere)
//    (không gồm Đặt cọc, Thu hộ).
//  - Khoản chi (chỉ Sub-category Ghi P&L) xếp dòng theo Category — pnlLineOfExpense: Chi phí trực tiếp · Chi phí nhân sự · Chi phí bán hàng ·
//    Chi phí G&A. Khoản chi cũ chưa có Category: gắn hợp đồng → trực tiếp, còn lại → G&A.
//  - OGS-446 (khớp sheet 08 FO): Chi phí nhân sự = khoản chi Category Payroll (lương, BHXH, freelancer) theo tháng của ngày khoản chi
//    (= Accounting Period (auto) của FO), CC02–CC04; Payroll của CC01 (delivery) → Chi phí trực tiếp. Thuế nộp thay (PIT 3335, GTGT 3331) và
//    tiền gửi / đầu tư (TK 1281) không vào P&L.
//  - LÃI GỘP = DT − trực tiếp; Biên lãi gộp % = Lãi gộp / DT × 100 (DT = 0 → "—"); EBITDA = Lãi gộp − nhân sự − bán hàng − G&A;
//    PBT = EBITDA − D&A; NPAT = PBT − Thuế TNDN. OGS-406: D&A, Thuế TNDN Thực tế OS chưa có nguồn số → ô "N/A" (không ghi 0); PBT / NPAT
//    khi đó tính như D&A / Thuế = 0 (chú thích dưới bảng: "chưa trừ Khấu hao / Thuế TNDN") và 2 ô Chênh lệch / % đạt của PBT / NPAT
//    = N/A (KH đã trừ D&A / Thuế, TT chưa trừ → không so được — góp ý Review OGS-406).
//  - Kế hoạch (Budget — Q1 PO 30/12: bảng Kế hoạch tháng fin_plan_line, coi như đã duyệt) theo lineKey (REVENUE · COGS · STAFF · SALES · GA ·
//    DA · CIT) từng tháng; quý / năm chỉ cộng khi ĐỦ mọi tháng, thiếu → N/A. Dòng tổng KH chỉ khi đủ dòng thành phần. Lọc khách / dự án /
//    dịch vụ / kênh → KH N/A mọi dòng.
//  - OGS-406 (V4, đúng 7 cột): Chỉ tiêu · Kế hoạch · % DT kế hoạch · Thực tế · % DT thực tế · Chênh lệch · % đạt / sử dụng.
//    % DT = dòng / Doanh thu cùng kỳ (cùng cột KH hoặc TT) × 100; DT = 0 / thiếu → N/A. Chênh lệch = TT − KH (Biên lãi gộp: điểm % "đpt").
//    % đạt (dòng doanh thu / lợi nhuận) và % sử dụng (dòng chi phí) cùng công thức TT / KH × 100; KH = 0 / thiếu → N/A.
//    Dòng Biên lãi gộp: 2 cột % DT và % đạt không áp dụng ("—").
//  - Lọc Cost Center → chỉ 4 dòng chi phí từ khoản chi có số Thực tế (của CC đó), các ô khác N/A.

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

/** num = có số; missing = thiếu số (N/A — vd chưa có kế hoạch); na = không tính được (N/A — mẫu số 0, chưa có nguồn số); blank = không áp dụng ("—"). */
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

/** "% đạt" (dòng doanh thu / lợi nhuận) · "% sử dụng" (dòng chi phí) · null (Biên lãi gộp — không áp dụng). */
export type PnlPctKind = "achieve" | "usage" | null;

export interface PnlRow {
  key: PnlRowKey;
  /** money = VND; percent = Biên gộp % (Chênh lệch tính theo điểm %). */
  unit: "money" | "percent";
  /** true = dòng chi phí (Chênh lệch dương là xấu). */
  cost: boolean;
  plan: PnlCell;
  /** OGS-406: % Doanh thu của cột Kế hoạch (dòng / DT kế hoạch × 100). */
  planPct: PnlCell;
  actual: PnlCell;
  /** OGS-406: % Doanh thu của cột Thực tế (dòng / DT thực tế × 100). */
  actualPct: PnlCell;
  diff: PnlCell;
  /** % đạt / % sử dụng = TT / KH × 100. */
  pct: PnlCell;
  pctKind: PnlPctKind;
}

/** Chênh lệch + % đạt từ KH / TT. OGS-406: KH thiếu / không áp dụng → cả 2 ô N/A; KH = 0 → % N/A. */
export function variance(plan: PnlCell, actual: PnlCell): { diff: PnlCell; pct: PnlCell } {
  if (plan.t !== "num" || actual.t !== "num") return { diff: NA, pct: NA };
  return { diff: num(actual.v - plan.v), pct: plan.v === 0 ? NA : num((actual.v / plan.v) * 100) };
}

/** % Doanh thu = ô / Doanh thu cùng cột × 100. Thiếu số / DT = 0 / DT thiếu → N/A (spec mục 9: kỳ không có doanh thu → mọi % N/A). */
export function pctOfRevenue(cell: PnlCell, revenue: PnlCell): PnlCell {
  if (cell.t !== "num" || revenue.t !== "num" || revenue.v === 0) return NA;
  return num((cell.v / revenue.v) * 100);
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
  /** Mã CC; null = thiếu CC. Dùng cho bộ lọc Trung tâm chi phí + OGS-446: Payroll của CC01 (delivery) → Chi phí trực tiếp. */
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

/** OGS-446: Cost Center đội thực hiện (delivery) — lương của CC này là chi phí trực tiếp (như sheet 08 FO). */
export const DELIVERY_COST_CENTER = "CC01";

/**
 * Khoản chi → dòng P&L theo Category (file FO): COGS/Direct Cost → Chi phí trực tiếp; Payroll → Chi phí nhân sự (không gồm delivery), riêng
 * Payroll của CC01 (delivery — OGS-446) → Chi phí trực tiếp; Sales & Marketing → Chi phí bán hàng; G&A → Chi phí G&A. Khoản chi cũ chưa có
 * Category: gắn hợp đồng → Chi phí trực tiếp, còn lại → Chi phí G&A.
 * (Khoản chi không Ghi P&L — thuế 3335 / 3331, 242, tiền gửi 1281… — đã bị loại trước ở DB — PNL_EXPENSE_WHERE.)
 */
export function pnlLineOfExpense(e: Pick<PnlExpenseFact, "hasContract" | "categoryId"> & { ccCode?: string | null }): PnlExpenseLine {
  switch (e.categoryId) {
    case "fincat_cogs":
      return "COGS";
    case "fincat_payroll":
      return (e.ccCode ?? "").trim().toUpperCase() === DELIVERY_COST_CENTER ? "COGS" : "STAFF";
    case "fincat_sales":
      return "SALES";
    case "fincat_ga":
      return "GA";
    default:
      return e.hasContract ? "COGS" : "GA";
  }
}

/**
 * OGS-446: khoản chi có vào P&L không (ô "Dòng P&L" ở chi tiết khoản chi / file xuất) — cùng luật PNL_EXPENSE_WHERE (finance-scope.ts):
 * không bị đánh dấu "Không ghi P&L", Sub-category (nếu có) Ghi P&L, và không phải tiền gửi / đầu tư TK 1281 (Sub-category hoặc Account override).
 */
export function expenseInPnl(e: { excludeFromPnl: boolean; accountOverride: string | null; subCategory: { inPnl: boolean; accountCode: string } | null }): boolean {
  if (e.excludeFromPnl) return false;
  if ((e.accountOverride ?? "").trim() === INVESTMENT_ACCOUNT_CODE) return false;
  if (!e.subCategory) return true;
  return e.subCategory.inPnl && e.subCategory.accountCode.trim() !== INVESTMENT_ACCOUNT_CODE;
}

/**
 * OGS-448: chữ ô «Dòng P&L» của 1 khoản chi (chi tiết khoản chi, file xuất sheet 04). Khoản trả trước có lịch phân bổ → «Chi phí G&A · phân
 * bổ 36 tháng (10/2026 – 09/2029)»; không lên P&L → null (nơi gọi hiện chữ «Không lên P&L» / «—»).
 */
export function expensePnlLineLabel(
  e: {
    inPnl: boolean;
    contractId: string | null;
    categoryId: string | null;
    costCenterCode: string | null;
    prepaidMonths?: number | null;
    prepaidStartMonth?: string | null;
  },
  t: FinMessages,
): string | null {
  if (!e.inPnl) return null;
  if (isPrepaidPlan({ months: e.prepaidMonths, startMonth: e.prepaidStartMonth })) {
    const r = prepaidRangeText({ months: e.prepaidMonths!, startMonth: e.prepaidStartMonth! });
    return fmt(t.prepaidLine, { line: t.rows.GA, months: e.prepaidMonths!, from: r.from, to: r.to });
  }
  return t.rows[pnlLineOfExpense({ hasContract: !!e.contractId, categoryId: e.categoryId, ccCode: e.costCenterCode })];
}

export interface PnlActuals {
  revenue: number;
  /** Chi phí trực tiếp. */
  cogs: number;
  /** Chi phí nhân sự (không gồm delivery) — OGS-446: khoản chi Payroll của CC02–CC04 (CC01 nằm ở Chi phí trực tiếp). */
  staff: number;
  sales: number;
  ga: number;
  /** Khấu hao (D&A) — OS chưa có nguồn số → null (ô "N/A", OGS-406). */
  da: number | null;
  /** Thuế TNDN — OS chưa có nguồn số (TASK-0293 đã hủy) → null (ô "N/A", không tự tính ưu đãi). */
  cit: number | null;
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
    da: null,
    cit: null,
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
  /** Đúng 12 dòng theo PNL_ROW_KEYS. */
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
  // D&A / Thuế TNDN chưa có số → PBT / NPAT chưa trừ khoản đó (ô D&A / Thuế vẫn N/A).
  const aPbt = aEbitda - (a.da ?? 0);
  const aNpat = aPbt - (a.cit ?? 0);
  const optional = (v: number | null): PnlCell => (v === null ? NA : num(v));

  // Doanh thu của từng cột (mẫu số % DT) — lọc CC: DT không tính theo CC → N/A.
  const planRevenue = ccFilter ? NA : p.REVENUE;
  const actualRevenue = ccFilter ? NA : num(a.revenue);
  const row = (key: PnlRowKey, planCell: PnlCell, actual: PnlCell, comparable = true): PnlRow => {
    const cost = COST_ROWS.has(key);
    // Lọc CC: chỉ 4 dòng chi phí từ khoản chi có số Thực tế; KH không có theo CC → N/A; các dòng khác N/A.
    const masked = !!ccFilter && !EXPENSE_LINES.has(key);
    const pc = ccFilter ? NA : planCell;
    const t = masked ? NA : actual;
    if (key === "MARGIN") {
      // Biên lãi gộp: Chênh lệch theo điểm %; % DT và % đạt không áp dụng.
      return { key, unit: "percent", cost, plan: pc, planPct: BLANK, actual: t, actualPct: BLANK, diff: variance(pc, t).diff, pct: BLANK, pctKind: null };
    }
    const v = masked || !comparable ? { diff: NA, pct: NA } : variance(pc, t);
    return {
      key,
      unit: "money",
      cost,
      plan: pc,
      planPct: pctOfRevenue(pc, planRevenue),
      actual: t,
      actualPct: pctOfRevenue(t, actualRevenue),
      ...v,
      pctKind: cost ? "usage" : "achieve",
    };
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
    row("DA", p.DA, optional(a.da)),
    row("PBT", pPbt, num(aPbt), a.da !== null),
    row("CIT", p.CIT, optional(a.cit)),
    row("NPAT", pNpat, num(aNpat), a.da !== null && a.cit !== null),
  ];
  return { rows, empty: input.invoices.length === 0 && input.expenses.length === 0, actuals: a };
}

// ---------- Thẻ KPI (OGS-406) ----------

export interface PnlKpis {
  /** Doanh thu thực tế + % kế hoạch (= % đạt của dòng Doanh thu). */
  revenue: { value: PnlCell; ofPlan: PnlCell };
  /** EBITDA + % doanh thu thực tế. */
  ebitda: { value: PnlCell; ofRevenue: PnlCell };
  /** Lợi nhuận sau thuế + % doanh thu thực tế. */
  npat: { value: PnlCell; ofRevenue: PnlCell };
}

/** 3 thẻ số của báo cáo — đọc thẳng từ các dòng của bảng (không tính lại) để thẻ và bảng luôn cùng số. */
export function pnlKpis(report: PnlReport): PnlKpis {
  const get = (key: PnlRowKey) => report.rows.find((r) => r.key === key)!;
  const rev = get("REVENUE");
  const ebitda = get("EBITDA");
  const npat = get("NPAT");
  return {
    revenue: { value: rev.actual, ofPlan: rev.pct },
    ebitda: { value: ebitda.actual, ofRevenue: ebitda.actualPct },
    npat: { value: npat.actual, ofRevenue: npat.actualPct },
  };
}

/** Trạng thái khóa của kỳ báo cáo: tháng → Đang mở / Đã khóa; quý / năm → Đã khóa khi MỌI tháng đã khóa, còn lại "x/y tháng đã khóa". */
export interface PnlLockStatus {
  lockedMonths: number;
  months: number;
}

export function pnlLockState(s: PnlLockStatus): "open" | "locked" | "partial" {
  if (s.lockedMonths === 0) return "open";
  return s.lockedMonths >= s.months ? "locked" : "partial";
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

// OGS-448: phân bổ trả trước có số lẻ đồng (không làm tròn từng tháng) → so sau khi làm tròn đồng (cộng số thực khác thứ tự lệch ~1e-9).
const checkLine = (report: number, source: number): PnlCheckLine => ({ report, source, diff: Math.round(report - source), ok: Math.abs(report - source) < 0.5 });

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
  /** OGS-406: thẻ "Kỳ báo cáo" (Đang mở / Đã khóa). */
  lock: PnlLockStatus;
  /** OGS-406: ô "Cần kiểm trước khóa kỳ" — checklist cộng các tháng của kỳ (không theo bộ lọc: khóa kỳ là cho cả công ty). */
  checklist: PeriodChecklist;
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

/** Chữ hiển thị của 1 ô. `signed` = thêm dấu + cho số dương (cột Chênh lệch). Thiếu số / không tính được → "N/A"; không áp dụng → "—". */
export function formatCell(cell: PnlCell, unit: "money" | "percent", locale: FinLocale, t: FinMessages, opts: { signed?: boolean; points?: boolean } = {}): string {
  if (cell.t === "missing" || cell.t === "na") return t.missing;
  if (cell.t === "blank") return "—";
  const v = unit === "percent" ? Math.round(cell.v * 10) / 10 : Math.round(cell.v);
  const text = v.toLocaleString(numberLocale(locale), { maximumFractionDigits: unit === "percent" ? 1 : 0 });
  const sign = opts.signed && v > 0 ? "+" : "";
  if (unit === "percent") return opts.points ? `${sign}${text} ${t.points}` : `${sign}${text}%`;
  return `${sign}${text}`;
}

/** Ô xuất file: số giữ nguyên số (tiền làm tròn đồng, % 1 số lẻ); thiếu số → "N/A"; không áp dụng → trống. */
export function exportCell(cell: PnlCell, unit: "money" | "percent", t: FinMessages): string | number {
  if (cell.t === "num") return unit === "percent" ? Math.round(cell.v * 10) / 10 : Math.round(cell.v);
  return cell.t === "missing" || cell.t === "na" ? t.missing : "";
}

/** Kiểu cột của file xuất (7 cột): chữ · tiền · % · tiền · % · tiền · %. */
export const PNL_EXPORT_KINDS = ["text", "money", "percent", "money", "percent", "money", "percent"] as const;

/** Bảng xuất file = đúng 7 cột / 12 dòng đang hiện trên màn hình (OGS-406: thêm 2 cột % Doanh thu). */
export function pnlExportMatrix(report: PnlReport, t: FinMessages): (string | number)[][] {
  const c = t.cols;
  const header = [c.line, c.plan, c.planPct, c.actual, c.actualPct, c.diff, c.pct];
  return [
    header,
    ...report.rows.map((r) => [
      rowLabel(r.key, t),
      exportCell(r.plan, r.unit, t),
      exportCell(r.planPct, "percent", t),
      exportCell(r.actual, r.unit, t),
      exportCell(r.actualPct, "percent", t),
      exportCell(r.diff, r.unit, t),
      exportCell(r.pct, "percent", t),
    ]),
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
