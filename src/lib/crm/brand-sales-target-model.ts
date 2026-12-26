import { isCommercialScope } from "@/lib/crm/customer-profile-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { selectableYears } from "@/lib/company-start";

// Mục tiêu GMV / NMV của Nhãn (OGS-213, V6.3 Bổ sung · 17) — luật THUẦN, dùng chung máy chủ / giao diện / test
// (brand-sales-target-model.test.ts). Máy chủ: brand-sales-target-server.ts · API: /api/v1/brands/<id>/sales-targets…
//  - NMV / GMV là doanh thu của KHÁCH trên sàn, không phải doanh thu OGS: không cộng vào doanh thu / KPI OGS, không ẩn theo quyền tiền
//    OGS-170. Khác ô "NMV target" của Deal / dự án (OGS-35/216) — phần này luôn ghi "Mục tiêu NMV của Nhãn".
//  - Mục tiêu năm: file .xlsx, chỉ đọc sheet đầu. Hàng 1 = 14 cột "Chỉ tiêu | Tháng 1 … Tháng 12 | Tổng năm"; 2 dòng "Target GMV",
//    "Target NMV" (không bắt buộc thứ tự, mỗi dòng đúng 1 lần); dòng trống bỏ qua. Sai bất kỳ ô nào → trả danh sách lỗi theo dòng, KHÔNG ghi.
//  - % tháng = thực tế ÷ mục tiêu tháng; % lũy kế (cách A — Anna chốt 23/12) = tổng thực tế các tháng đã có số ÷ tổng mục tiêu của chính các
//    tháng đó. "—" (null) khi chưa có số / mục tiêu = 0. Làm tròn 1 chữ số thập phân.
//  - Quyền: xem = CEO / Commercial Manager / Commercial Staff (isCommercialScope) mở được khách của Nhãn; ghi = Commercial Manager / Staff
//    (phạm vi "limited" có nhóm manager | staff) — CEO / Admin chỉ xem; chỉ Finance / chỉ People → 403.

export const SALES_METRICS = ["GMV", "NMV"] as const;
export type SalesMetric = (typeof SALES_METRICS)[number];

export const MONTH_COUNT = 12;
export const MONTHS: readonly number[] = Array.from({ length: MONTH_COUNT }, (_, i) => i + 1);

/** Trần 1 ô số (VND) — 100 nghìn tỷ; tổng 12 tháng vẫn nằm trong số nguyên an toàn của JS. */
export const MAX_SALES_AMOUNT = 100_000_000_000_000;

/** File mục tiêu tối đa 2 MB. */
export const TARGET_FILE_MAX_BYTES = 2 * 1024 * 1024;

// ---------- Năm ----------

/** Năm chọn được: năm trước, năm nay, năm sau (giả định spec mục 12 — nới ở đây); bỏ năm trước 2026 (OGS-286). */
export function salesYearsOf(currentYear: number): number[] {
  return selectableYears([currentYear - 1, currentYear, currentYear + 1]);
}

/** Năm hợp lệ để đọc (2000–2100). Không hợp lệ → null. */
export function parseSalesYear(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{4}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null;
}

// ---------- Quyền ----------

export interface SalesTargetCan {
  /** Xem tab / thẻ trang chủ / API GET. */
  view: boolean;
  /** Upload mục tiêu, nhập / sửa số thực tế. */
  write: boolean;
}

/** Quyền theo vai (máy chủ kiểm thêm: mở được khách của Nhãn theo OGS-174). */
export function salesTargetCan(scope: WorkViewScope | undefined): SalesTargetCan {
  const view = isCommercialScope(scope);
  const write = !!scope && scope.kind === "limited" && (scope.groups.includes("manager") || scope.groups.includes("staff"));
  return { view, write: view && write };
}

// ---------- File mẫu ----------

export const TARGET_LABEL_HEADER = "Chỉ tiêu";
export const TARGET_TOTAL_HEADER = "Tổng năm";
export const targetMonthHeader = (month: number) => `Tháng ${month}`;
export const TARGET_SHEET_HEADER: readonly string[] = [TARGET_LABEL_HEADER, ...MONTHS.map(targetMonthHeader), TARGET_TOTAL_HEADER];
export const TARGET_COLUMN_COUNT = TARGET_SHEET_HEADER.length; // 14
export const TARGET_ROW_LABEL: Readonly<Record<SalesMetric, string>> = { GMV: "Target GMV", NMV: "Target NMV" };
export const TARGET_TEMPLATE_SHEET = "Muc tieu";
export const TARGET_TEMPLATE_FILE = "mau-muc-tieu-gmv-nmv.xlsx";

/** Bảng file mẫu: hàng tiêu đề + 2 dòng Target GMV / Target NMV, các ô số để trống. */
export function targetTemplateTable(): string[][] {
  return [[...TARGET_SHEET_HEADER], ...SALES_METRICS.map((m) => [TARGET_ROW_LABEL[m], ...Array<string>(TARGET_COLUMN_COUNT - 1).fill("")])];
}

// ---------- Đọc file mục tiêu ----------

/** 1 ô đọc từ sheet: số Excel giữ nguyên kiểu number, còn lại là chuỗi; ô trống = null / "". */
export type RawCell = string | number | null | undefined;

export type TargetIssueCode =
  | "not_xlsx"
  | "too_big"
  | "empty_sheet"
  | "bad_header"
  | "unknown_label"
  | "duplicate_label"
  | "missing_label"
  | "empty"
  | "negative"
  | "decimal"
  | "not_number"
  | "too_large"
  | "total_mismatch";

export interface TargetIssue {
  code: TargetIssueCode;
  /** Số dòng Excel (1 = hàng tiêu đề). null = lỗi cả file. */
  row: number | null;
  /** Chỉ tiêu của dòng (khi đã nhận ra). */
  metric: SalesMetric | null;
  /** Cột theo mẫu: 0 = Chỉ tiêu, 1–12 = Tháng, 13 = Tổng năm. null = cả dòng / cả file. */
  col: number | null;
  /** Nội dung ô gây lỗi (cắt ngắn) — chữ lạ, tiêu đề sai. */
  value: string | null;
  /** Số đúng (vd tổng 12 tháng khi Tổng năm lệch). */
  expected: number | null;
  /** Dòng đã có chỉ tiêu này (lỗi trùng). */
  firstRow: number | null;
}

export interface ParsedTargets {
  GMV: number[];
  NMV: number[];
  totals: Record<SalesMetric, number>;
}

export type TargetParseResult = { ok: true; targets: ParsedTargets } | { ok: false; issues: TargetIssue[] };

const issue = (code: TargetIssueCode, extra: Partial<TargetIssue> = {}): TargetIssue => ({
  code,
  row: null,
  metric: null,
  col: null,
  value: null,
  expected: null,
  firstRow: null,
  ...extra,
});

const shortText = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);
const cellString = (c: RawCell): string => (c === null || c === undefined ? "" : typeof c === "number" ? String(c) : c);
const norm = (s: string) => s.normalize("NFC").replace(/[\s\u00a0\u202f]+/g, " ").trim().toLowerCase();
const isBlank = (c: RawCell) => cellString(c).replace(/[\s\u00a0\u202f]+/g, "") === "";

export type AmountParse = { ok: true; value: number } | { ok: false; code: "empty" | "negative" | "decimal" | "not_number" | "too_large" };

/**
 * 1 ô số tiền: số Excel (nguyên, ≥ 0), hoặc chữ chỉ gồm chữ số kèm dấu chấm / phẩy / khoảng trắng ngăn nghìn (mỗi nhóm sau đúng 3 chữ số —
 * "1.500.000", "1,500,000", "1 500 000"). Ô trống, số âm, số lẻ, chữ khác → lỗi.
 */
export function parseAmountCell(cell: RawCell): AmountParse {
  if (typeof cell === "number") {
    if (!Number.isFinite(cell)) return { ok: false, code: "not_number" };
    if (cell < 0) return { ok: false, code: "negative" };
    if (!Number.isInteger(cell)) return { ok: false, code: "decimal" };
    if (cell > MAX_SALES_AMOUNT) return { ok: false, code: "too_large" };
    return { ok: true, value: cell };
  }
  const s = cellString(cell).replace(/[\u00a0\u202f]/g, " ").trim();
  if (s === "") return { ok: false, code: "empty" };
  const neg = /^-\s*\d/.test(s);
  const body = neg ? s.replace(/^-\s*/, "") : s;
  let digits: string | null = null;
  if (/^\d+$/.test(body)) digits = body;
  else if (/^\d{1,3}(?:[., ]\d{3})+$/.test(body)) digits = body.replace(/[., ]/g, "");
  if (digits === null) {
    if (/^\d+[.,]\d+$/.test(body)) return { ok: false, code: neg ? "negative" : "decimal" };
    return { ok: false, code: "not_number" };
  }
  if (neg && /[1-9]/.test(digits)) return { ok: false, code: "negative" };
  if (digits.length > 16) return { ok: false, code: "too_large" };
  const value = Number(digits);
  if (value > MAX_SALES_AMOUNT) return { ok: false, code: "too_large" };
  return { ok: true, value };
}

/** Nhận chỉ tiêu từ cột A ("Target GMV" / "Target NMV", không phân biệt hoa thường, thừa khoảng trắng). */
function labelMetric(cell: RawCell): SalesMetric | null {
  const k = norm(cellString(cell));
  return SALES_METRICS.find((m) => norm(TARGET_ROW_LABEL[m]) === k) ?? null;
}

/**
 * Kiểm + đọc sheet đầu của file mục tiêu (bảng từ ô A1, dòng 1 = tiêu đề). Gom MỌI lỗi (không dừng ở lỗi đầu) để người dùng sửa 1 lần.
 * Cột sau Tổng năm bỏ qua. Không có lỗi → 24 số tháng + 2 tổng năm.
 */
export function parseTargetSheet(rows: readonly (readonly RawCell[])[]): TargetParseResult {
  if (rows.length === 0 || rows.every((r) => r.every(isBlank))) return { ok: false, issues: [issue("empty_sheet")] };
  const issues: TargetIssue[] = [];
  const header = rows[0] ?? [];
  for (let c = 0; c < TARGET_COLUMN_COUNT; c++) {
    if (norm(cellString(header[c])) !== norm(TARGET_SHEET_HEADER[c])) {
      issues.push(issue("bad_header", { row: 1, col: c, value: shortText(cellString(header[c]).trim()) }));
    }
  }
  // Tiêu đề sai → không đọc tiếp (cột có thể lệch, lỗi từng ô sẽ sai nghĩa).
  if (issues.length > 0) return { ok: false, issues };

  const found = new Map<SalesMetric, { row: number; values: number[]; total: number }>();
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const cells = Array.from({ length: TARGET_COLUMN_COUNT }, (_, c) => row[c]);
    if (cells.every(isBlank)) continue;
    const excelRow = r + 1;
    const metric = labelMetric(cells[0]);
    if (!metric) {
      issues.push(issue("unknown_label", { row: excelRow, col: 0, value: shortText(cellString(cells[0]).trim()) }));
      continue;
    }
    const first = found.get(metric);
    if (first) {
      issues.push(issue("duplicate_label", { row: excelRow, metric, col: 0, firstRow: first.row }));
      continue;
    }
    const values: number[] = [];
    let rowOk = true;
    for (let c = 1; c < TARGET_COLUMN_COUNT; c++) {
      const p = parseAmountCell(cells[c]);
      if (p.ok) values.push(p.value);
      else {
        rowOk = false;
        const raw = cellString(cells[c]).trim();
        issues.push(issue(p.code, { row: excelRow, metric, col: c, value: p.code === "not_number" ? shortText(raw) : null }));
      }
    }
    const months = values.slice(0, MONTH_COUNT);
    const total = values[MONTH_COUNT];
    found.set(metric, { row: excelRow, values: months, total: total ?? 0 });
    if (rowOk) {
      const sum = months.reduce((s, v) => s + v, 0);
      if (sum !== total) issues.push(issue("total_mismatch", { row: excelRow, metric, col: TARGET_COLUMN_COUNT - 1, expected: sum }));
    }
  }
  for (const m of SALES_METRICS) if (!found.has(m)) issues.push(issue("missing_label", { metric: m }));
  if (issues.length > 0) return { ok: false, issues };
  const gmv = found.get("GMV")!;
  const nmv = found.get("NMV")!;
  return { ok: true, targets: { GMV: gmv.values, NMV: nmv.values, totals: { GMV: gmv.total, NMV: nmv.total } } };
}

/** File có phải .xlsx không (tên đuôi .xlsx + phần đầu là file zip "PK\x03\x04"). File .xls / .csv đổi đuôi đều bị chặn. */
export function looksLikeXlsx(fileName: string, head: Uint8Array): boolean {
  return /\.xlsx$/i.test(fileName.trim()) && head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

/** Bản chụp lưu ở lịch sử upload (24 số tháng + 2 tổng năm). */
export function targetSnapshot(t: ParsedTargets) {
  return { gmv: [...t.GMV], nmv: [...t.NMV], gmv_total: t.totals.GMV, nmv_total: t.totals.NMV };
}

// ---------- Câu lỗi (API / agent; giao diện dịch theo mã) ----------

const fmtVi = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 0 });

export const SALES_MSG = {
  forbidden: "Bạn không có quyền xem mục tiêu GMV/NMV của nhãn này",
  writeForbidden: "Chỉ Commercial Manager hoặc Commercial Executive phụ trách nhãn được upload mục tiêu và nhập số thực tế",
  brandNotFound: "Không tìm thấy nhãn của khách",
  yearInvalid: "Năm không hợp lệ — chỉ chọn năm trước, năm nay hoặc năm sau",
  fileMissing: "Chưa chọn file mục tiêu",
  fileInvalid: "File mục tiêu không hợp lệ — xem danh sách lỗi",
  bodyInvalid: "Dữ liệu số thực tế không hợp lệ",
} as const;

const AMOUNT_TEXT: Record<"empty" | "negative" | "decimal" | "not_number" | "too_large", string> = {
  empty: "ô trống",
  negative: "số âm",
  decimal: "số lẻ, chỉ nhận số nguyên",
  not_number: "không phải số",
  too_large: "số quá lớn",
};

const colName = (col: number | null) =>
  col === null ? "" : col === 0 ? TARGET_LABEL_HEADER : col === TARGET_COLUMN_COUNT - 1 ? TARGET_TOTAL_HEADER : targetMonthHeader(col);

/** Câu lỗi tiếng Việt của 1 lỗi file, vd "Dòng 3 (Target NMV), cột Tháng 5: ô trống". */
export function targetIssueMessage(i: TargetIssue): string {
  const where = i.row === null ? "" : `Dòng ${i.row}${i.metric ? ` (${TARGET_ROW_LABEL[i.metric]})` : ""}`;
  const cell = `${where}${i.col !== null ? `, cột ${colName(i.col)}` : ""}`;
  switch (i.code) {
    case "not_xlsx":
      return "File phải là Excel .xlsx";
    case "too_big":
      return "File quá lớn (tối đa 2 MB)";
    case "empty_sheet":
      return "Trang tính đầu tiên trống";
    case "bad_header":
      return `Dòng 1 (tiêu đề), cột ${colName(i.col)}: phải là "${colName(i.col)}"${i.value ? ` (đang là "${i.value}")` : " (đang trống)"}`;
    case "unknown_label":
      return `${where}: cột ${TARGET_LABEL_HEADER} phải là "Target GMV" hoặc "Target NMV"${i.value ? ` (đang là "${i.value}")` : " (đang trống)"}`;
    case "duplicate_label":
      return `${where}: có 2 dòng ${i.metric ? TARGET_ROW_LABEL[i.metric] : ""} (đã có ở dòng ${i.firstRow})`;
    case "missing_label":
      return `Thiếu dòng ${i.metric ? TARGET_ROW_LABEL[i.metric] : ""}`;
    case "total_mismatch":
      return `${cell}: lệch tổng 12 tháng (tổng 12 tháng là ${fmtVi(i.expected ?? 0)})`;
    default:
      return `${cell}: ${AMOUNT_TEXT[i.code]}${i.code === "not_number" && i.value ? ` ("${i.value}")` : ""}`;
  }
}

/** Lỗi file trả ra API (snake_case) — giao diện dịch theo `code`, agent đọc `message`. */
export interface TargetIssueDto {
  code: TargetIssueCode;
  row: number | null;
  metric: SalesMetric | null;
  col: number | null;
  value: string | null;
  expected: number | null;
  first_row: number | null;
  message: string;
}

export const targetIssueDto = (i: TargetIssue): TargetIssueDto => ({
  code: i.code,
  row: i.row,
  metric: i.metric,
  col: i.col,
  value: i.value,
  expected: i.expected,
  first_row: i.firstRow,
  message: targetIssueMessage(i),
});

// ---------- Tính % ----------

/** Làm tròn 1 chữ số thập phân. */
export const round1 = (x: number) => Math.round(x * 10) / 10;

/** % tháng = thực tế ÷ mục tiêu × 100 (1 chữ số thập phân). null ("—") khi chưa có số thực tế, chưa có mục tiêu hoặc mục tiêu = 0. */
export function monthPct(actual: number | null | undefined, target: number | null | undefined): number | null {
  if (actual === null || actual === undefined || target === null || target === undefined || target <= 0) return null;
  return round1((actual * 100) / target);
}

export interface CumulativeFigure {
  /** Tổng thực tế các tháng đã có số. */
  actual: number;
  /** Tổng mục tiêu của chính các tháng đó. */
  target: number;
  /** null = "—" (chưa tháng nào có số, hoặc tổng mục tiêu = 0). */
  pct: number | null;
  /** Số tháng đã có số thực tế. */
  months: number;
}

/** % lũy kế cách A: tổng thực tế các tháng đã có số ÷ tổng mục tiêu của chính các tháng đó. Tháng trống (null) không tính. */
export function cumulative(pairs: readonly { actual: number | null | undefined; target: number | null | undefined }[]): CumulativeFigure {
  let actual = 0;
  let target = 0;
  let months = 0;
  for (const p of pairs) {
    if (p.actual === null || p.actual === undefined) continue;
    months += 1;
    actual += p.actual;
    target += p.target ?? 0;
  }
  return { actual, target, months, pct: months > 0 && target > 0 ? round1((actual * 100) / target) : null };
}

// ---------- Bảng 12 tháng ----------

export interface TargetFact {
  metric: string;
  month: number;
  amount: number;
}

export interface ActualFact {
  month: number;
  gmvActual: number | null;
  nmvActual: number | null;
  updatedBy: string | null;
  /** ISO. */
  updatedAt: string | null;
}

export interface SalesMonthRow {
  month: number;
  gmv_target: number | null;
  gmv_actual: number | null;
  gmv_pct: number | null;
  nmv_target: number | null;
  nmv_actual: number | null;
  nmv_pct: number | null;
  updated_by: string | null;
  updated_at: string | null;
}

export interface SalesTable {
  rows: SalesMonthRow[];
  cumulative: { gmv: CumulativeFigure; nmv: CumulativeFigure };
  /** Tổng mục tiêu cả năm (null = chưa có mục tiêu). */
  target_totals: { gmv: number; nmv: number } | null;
}

/** Ghép mục tiêu + số thực tế → 12 dòng + hàng Lũy kế. Chưa có mục tiêu → cột mục tiêu null, % "—". */
export function buildSalesTable(targets: readonly TargetFact[], actuals: readonly ActualFact[]): SalesTable {
  const t = new Map<string, number>();
  for (const x of targets) if (x.month >= 1 && x.month <= MONTH_COUNT) t.set(`${x.metric}:${x.month}`, x.amount);
  const a = new Map<number, ActualFact>();
  for (const x of actuals) a.set(x.month, x);
  const rows: SalesMonthRow[] = MONTHS.map((month) => {
    const gmvTarget = t.get(`GMV:${month}`) ?? null;
    const nmvTarget = t.get(`NMV:${month}`) ?? null;
    const act = a.get(month);
    const gmvActual = act?.gmvActual ?? null;
    const nmvActual = act?.nmvActual ?? null;
    return {
      month,
      gmv_target: gmvTarget,
      gmv_actual: gmvActual,
      gmv_pct: monthPct(gmvActual, gmvTarget),
      nmv_target: nmvTarget,
      nmv_actual: nmvActual,
      nmv_pct: monthPct(nmvActual, nmvTarget),
      updated_by: act?.updatedBy ?? null,
      updated_at: act?.updatedAt ?? null,
    };
  });
  const hasTarget = targets.length > 0;
  return {
    rows,
    cumulative: {
      gmv: cumulative(rows.map((r) => ({ actual: r.gmv_actual, target: r.gmv_target }))),
      nmv: cumulative(rows.map((r) => ({ actual: r.nmv_actual, target: r.nmv_target }))),
    },
    target_totals: hasTarget
      ? { gmv: rows.reduce((s, r) => s + (r.gmv_target ?? 0), 0), nmv: rows.reduce((s, r) => s + (r.nmv_target ?? 0), 0) }
      : null,
  };
}

// ---------- Dữ liệu tab (API GET) ----------

export interface SalesUploadRow {
  id: string;
  uploaded_by: string | null;
  uploaded_at: string;
  file_name: string;
}

export interface BrandSalesView extends SalesTable {
  brand: { id: string; name: string };
  year: number;
  /** Năm chọn được (năm trước, năm nay, năm sau). */
  years: number[];
  /** Tháng hiện tại (giờ VN) nếu đang xem năm nay, không thì null. */
  current_month: number | null;
  has_target: boolean;
  can_write: boolean;
  /** Lịch sử upload, mới nhất trước. */
  uploads: SalesUploadRow[];
}

// ---------- Lưu số thực tế ----------

export interface ActualInputRow {
  month: number;
  gmv: number | null;
  nmv: number | null;
}

export type ActualsParse = { ok: true; year: number; rows: ActualInputRow[] } | { ok: false; error: string };

/** 1 ô thực tế: trống (null / "") = chưa có số; còn lại cùng luật ô số của file mục tiêu. */
function parseActualCell(v: unknown): AmountParse | { ok: true; value: null } {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return { ok: true, value: null };
  if (typeof v !== "number" && typeof v !== "string") return { ok: false, code: "not_number" };
  return parseAmountCell(v);
}

/**
 * Thân PUT số thực tế: { year, rows: [{ month, gmv_actual, nmv_actual }] } — tối đa 12 dòng, tháng 1–12 không trùng. Ô trống = xoá số
 * (tháng đó không tính vào lũy kế). Tháng không gửi lên giữ nguyên.
 */
export function parseActualsInput(body: unknown): ActualsParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: SALES_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const year = parseSalesYear(b.year);
  if (year === null) return { ok: false, error: SALES_MSG.yearInvalid };
  if (!Array.isArray(b.rows) || b.rows.length > MONTH_COUNT) return { ok: false, error: SALES_MSG.bodyInvalid };
  const seen = new Set<number>();
  const rows: ActualInputRow[] = [];
  for (const raw of b.rows as unknown[]) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: SALES_MSG.bodyInvalid };
    const r = raw as Record<string, unknown>;
    const month = r.month;
    if (typeof month !== "number" || !Number.isInteger(month) || month < 1 || month > MONTH_COUNT || seen.has(month)) {
      return { ok: false, error: SALES_MSG.bodyInvalid };
    }
    seen.add(month);
    const gmv = parseActualCell(r.gmv_actual);
    if (!gmv.ok) return { ok: false, error: `Tháng ${month}, Thực tế GMV: ${AMOUNT_TEXT[gmv.code]}` };
    const nmv = parseActualCell(r.nmv_actual);
    if (!nmv.ok) return { ok: false, error: `Tháng ${month}, Thực tế NMV: ${AMOUNT_TEXT[nmv.code]}` };
    rows.push({ month, gmv: gmv.value, nmv: nmv.value });
  }
  return { ok: true, year, rows };
}

/**
 * Dòng cần ghi: số khác bản đang lưu (dòng chưa có trong DB coi là trống). Dòng không đổi giữ nguyên người sửa / lúc sửa cũ. Dòng chưa có mà
 * gửi trống cả 2 ô → bỏ qua (không tạo dòng rỗng).
 */
export function changedActuals(
  existing: readonly { month: number; gmvActual: number | null; nmvActual: number | null }[],
  incoming: readonly ActualInputRow[],
): ActualInputRow[] {
  const cur = new Map(existing.map((e) => [e.month, e]));
  return incoming.filter((r) => {
    const e = cur.get(r.month);
    return (e?.gmvActual ?? null) !== r.gmv || (e?.nmvActual ?? null) !== r.nmv;
  });
}

// ---------- Thẻ Trang chủ "Mục tiêu NMV của Nhãn" ----------

export interface HomeBrandNmv {
  brandId: string;
  brandName: string;
  customerName: string;
  /** Mục tiêu NMV tháng này (null = tháng này chưa có mục tiêu). */
  target: number | null;
  /** NMV thực tế tháng này (null = chưa có số). */
  actual: number | null;
  monthPct: number | null;
  ytdPct: number | null;
  href: string;
}

export interface HomeBrandFact {
  id: string;
  name: string;
  customerName: string;
  href: string;
}

/** Thứ tự Nhãn trên thẻ: theo tên (tiếng Việt), bằng nhau theo id. */
export const compareBrandFacts = (a: HomeBrandFact, b: HomeBrandFact) => a.name.localeCompare(b.name, "vi") || a.id.localeCompare(b.id);

/**
 * Dòng thẻ: mỗi Nhãn có mục tiêu NMV trong năm (đã lọc quyền xem ở DB) — mục tiêu / thực tế / % tháng này + % lũy kế (cùng hàm với tab nên số
 * khớp). Xếp theo tên Nhãn, tối đa `limit`.
 */
export function homeBrandNmvRows(input: {
  brands: readonly HomeBrandFact[];
  targets: readonly (TargetFact & { brandId: string })[];
  actuals: readonly { brandId: string; month: number; nmvActual: number | null }[];
  month: number;
  limit: number;
}): HomeBrandNmv[] {
  const withTarget = new Set(input.targets.filter((t) => t.metric === "NMV").map((t) => t.brandId));
  return input.brands
    .filter((b) => withTarget.has(b.id))
    .sort(compareBrandFacts)
    .slice(0, input.limit)
    .map((b) => {
      const table = buildSalesTable(
        input.targets.filter((t) => t.brandId === b.id),
        input.actuals
          .filter((x) => x.brandId === b.id)
          .map((x) => ({ month: x.month, gmvActual: null, nmvActual: x.nmvActual, updatedBy: null, updatedAt: null })),
      );
      const row = table.rows[input.month - 1];
      return {
        brandId: b.id,
        brandName: b.name,
        customerName: b.customerName,
        target: row?.nmv_target ?? null,
        actual: row?.nmv_actual ?? null,
        monthPct: row?.nmv_pct ?? null,
        ytdPct: table.cumulative.nmv.pct,
        href: b.href,
      };
    });
}

// ---------- Hiển thị ----------

/** % luôn 1 chữ số thập phân: VI "80,0%" · EN "80.0%". null → "—". */
export function formatSalesPct(pct: number | null | undefined, locale: "vi" | "en"): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "—";
  const s = pct.toFixed(1);
  return `${locale === "vi" ? s.replace(".", ",") : s}%`;
}

/** Ô nhập số thực tế: giữ chữ số, chèn dấu ngăn nghìn theo ngôn ngữ (VI "1.500.000" · EN "1,500,000"). */
export function groupDigits(raw: string, locale: "vi" | "en"): string {
  const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 15);
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, locale === "vi" ? "." : ",");
}
