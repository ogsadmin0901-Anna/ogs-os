import { COST_CENTERS, countsAsRevenue } from "@/lib/finance/finance-catalog";
import { fmt, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";
import { vnParts } from "@/lib/vn-time";

// Báo cáo Doanh thu / Chi phí / Lợi nhuận — Kế hoạch vs Thực tế (OGS-85, spec mục 6–7). THUẦN (không DB, không giờ hệ thống — "bây giờ"
// do người gọi truyền vào). Đọc DB: pnl-queries.ts. Test: pnl-model.test.ts.
//
// Cách tính (số trước VAT, ngày theo lịch VN — cột @db.Date):
//  - Doanh thu TT = tổng hóa đơn có ngày hóa đơn trong kỳ (hóa đơn chưa có trạng thái hủy → lấy hết).
//  - Giá vốn TT = khoản chi gắn hợp đồng (theo ngày khoản chi — cùng ngày khóa kỳ dùng). Thiếu CC vẫn vào Giá vốn.
//  - Chi phí CC TT = khoản chi KHÔNG gắn hợp đồng, nhóm theo mã CC. Không gắn hợp đồng + thiếu CC = "Chi phí chưa phân loại".
//  - Lãi gộp = DT − GV; Biên gộp % = Lãi gộp / DT × 100 (DT = 0 → "—"); Lợi nhuận = Lãi gộp − Σ CC − Chưa phân loại.
//  - Kế hoạch theo lineKey của từng tháng; quý / năm chỉ cộng khi ĐỦ mọi tháng, thiếu → "Chưa có". Lãi gộp / Biên / Lợi nhuận KH chỉ khi
//    đủ dòng thành phần. "Chưa phân loại" không có dòng KH → "—". Lọc khách / dự án / dịch vụ / kênh → KH "Chưa có" mọi dòng.
//  - Chênh lệch = TT − KH; % đạt = TT / KH × 100. KH "Chưa có" → 2 ô trống; KH = 0 → % đạt "—".
//  - Lọc Cost Center → chỉ dòng chi phí của CC đó có số, các dòng khác "—".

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

/** ?period= → kỳ; lạ / thiếu → tháng hiện tại. */
export function parsePnlPeriod(value: unknown, now: Date): PnlPeriod {
  return parsePeriodKey(value) ?? currentMonthPeriod(now);
}

/** Kỳ mặc định khi đổi loại kỳ: kỳ chứa tháng đầu của kỳ đang chọn. */
export function periodKeyOfKind(kind: PeriodKind, current: PnlPeriod): string {
  const [y, m] = current.months[0].split("-").map(Number);
  if (kind === "month") return monthKey(y, m);
  if (kind === "quarter") return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
  return String(y);
}

/** Danh sách kỳ để chọn: từ năm hiện tại − 2 đến năm hiện tại + 1, mới nhất trước. Kỳ đang chọn ngoài khoảng vẫn được thêm. */
export function periodChoices(kind: PeriodKind, now: Date, selected?: string): string[] {
  const y = vnParts(now).year;
  const out: string[] = [];
  for (let year = y + 1; year >= y - 2; year--) {
    if (kind === "year") out.push(String(year));
    else if (kind === "quarter") for (let q = 4; q >= 1; q--) out.push(`${year}-Q${q}`);
    else for (let m = 12; m >= 1; m--) out.push(monthKey(year, m));
  }
  if (selected && parsePeriodKey(selected)?.kind === kind && !out.includes(selected)) out.unshift(selected);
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

export type PnlRowKey = "REVENUE" | "COGS" | "GROSS" | "MARGIN" | `CC:${string}` | "UNCLASSIFIED" | "PROFIT";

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
  /** Có gắn hợp đồng → Giá vốn. */
  hasContract: boolean;
  /** Mã CC; null = thiếu CC. */
  ccCode: string | null;
}

export interface PnlPlanFact {
  month: string;
  lineKey: string;
  amount: number;
}

export const PLAN_REVENUE = "REVENUE";
export const PLAN_COGS = "COGS";
export const planCcKey = (code: string) => `CC:${code}`;

export interface PnlActuals {
  revenue: number;
  cogs: number;
  /** Theo mã CC (chỉ khoản chi không gắn hợp đồng). */
  cc: Map<string, number>;
  unclassified: number;
  /** Tổng mọi khoản chi đã xếp vào báo cáo (GV + CC + chưa phân loại). */
  expenseTotal: number;
}

export function actualsOf(invoices: readonly PnlInvoiceFact[], expenses: readonly PnlExpenseFact[]): PnlActuals {
  const cc = new Map<string, number>();
  let cogs = 0;
  let unclassified = 0;
  for (const e of expenses) {
    if (e.hasContract) cogs += e.amountExVat;
    else if (e.ccCode) cc.set(e.ccCode, (cc.get(e.ccCode) ?? 0) + e.amountExVat);
    else unclassified += e.amountExVat;
  }
  const ccSum = [...cc.values()].reduce((s, v) => s + v, 0);
  return {
    revenue: invoices.reduce((s, i) => (countsAsRevenue(i.revenueType) ? s + i.amountExVat : s), 0),
    cogs,
    cc,
    unclassified,
    expenseTotal: cogs + ccSum + unclassified,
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

/** Mã CC thành dòng: CC01–CC04 cố định + mã lạ có trong số thực tế / đang lọc (xếp theo mã). */
export function ccRowCodes(actualCodes: Iterable<string>, filterCc: string | null): string[] {
  const codes = new Set<string>(COST_CENTERS.map((c) => c.code));
  for (const c of actualCodes) codes.add(c);
  if (filterCc) codes.add(filterCc);
  return [...codes].sort();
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

export function buildPnlReport(input: PnlReportInput): PnlReport {
  const { period, filters } = input;
  const a = actualsOf(input.invoices, input.expenses);
  const contractFilter = hasContractFilter(filters);
  const codes = ccRowCodes(a.cc.keys(), filters.cc);

  const plan = (lineKey: string): PnlCell => (contractFilter ? MISSING : planOf(lineKey, period.months, input.plan));
  const pRevenue = plan(PLAN_REVENUE);
  const pCogs = plan(PLAN_COGS);
  const pCc = new Map(codes.map((c) => [c, plan(planCcKey(c))]));
  const pGross = pRevenue.t === "num" && pCogs.t === "num" ? num(pRevenue.v - pCogs.v) : MISSING;
  const pCcValues = [...pCc.values()];
  const pProfit = pGross.t === "num" && pCcValues.every((c) => c.t === "num") ? num(pGross.v - pCcValues.reduce((s, c) => s + (c.t === "num" ? c.v : 0), 0)) : MISSING;
  const pUnclassified = contractFilter ? MISSING : NA;

  const aGrossValue = a.revenue - a.cogs;
  const aGross = num(aGrossValue);
  const aCcSum = [...a.cc.values()].reduce((s, v) => s + v, 0);

  const row = (key: PnlRowKey, planCell: PnlCell, actual: PnlCell, opts: { unit?: "money" | "percent"; cost?: boolean } = {}): PnlRow => {
    const masked = !!filters.cc && key !== `CC:${filters.cc}`;
    const p = masked ? NA : planCell;
    const t = masked ? NA : actual;
    const v = masked ? { diff: NA, pct: NA } : variance(p, t);
    return { key, unit: opts.unit ?? "money", cost: !!opts.cost, plan: p, actual: t, ...v };
  };

  const rows: PnlRow[] = [
    row("REVENUE", pRevenue, num(a.revenue)),
    row("COGS", pCogs, num(a.cogs), { cost: true }),
    row("GROSS", pGross, aGross),
    row("MARGIN", marginCell(pGross, pRevenue), marginCell(aGross, num(a.revenue)), { unit: "percent" }),
    ...codes.map((c) => row(`CC:${c}`, pCc.get(c)!, num(a.cc.get(c) ?? 0), { cost: true })),
    row("UNCLASSIFIED", pUnclassified, num(a.unclassified), { cost: true }),
    row("PROFIT", pProfit, num(aGrossValue - aCcSum - a.unclassified)),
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
  if (key.startsWith("CC:")) {
    const code = key.slice(3);
    const name = COST_CENTERS.find((c) => c.code === code)?.name;
    return `${t.rows.cost} ${code}${name ? ` · ${name}` : ""}`;
  }
  return t.rows[key as Exclude<PnlRowKey, `CC:${string}`>];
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
