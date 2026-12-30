import type { ExportColumn, ExportValue } from "@/lib/finance/finance-export-model";
import { formatDmy, formatMoneyVnd, headerKey, parseSheetDate } from "@/lib/finance/invoice-sheet03-model";

// OGS-250 — tab Đối soát ngân hàng theo ĐÚNG sheet "06 Bank Reconciliation" (file 03. OGS_FIN_Operations_Master):
//  - Bảng A (13 cột): 1 dòng khớp MAT-NNNN = 1 giao dịch NH × 1 chứng từ (fin_bank_match).
//  - Bảng B "Đối chiếu số dư theo sao kê tháng" (10 cột): 4 số "(sao kê)" kế toán nhập theo tháng (fin_bank_month_statement) + tổng sheet 05.
// MỘT chỗ dùng chung cho bảng (recon-arap-tabs.tsx), file Xuất Excel (finance-export.ts) và cột "Số đã khớp / Matching Status / Chứng từ
// khớp" của sheet 05 (bank-sheet05-model.ts). THUẦN (không DB, không giờ hệ thống). Test: bank-sheet06-model.test.ts.
//  - Tên cột giữ nguyên như sheet (Anna chốt 24/12) — không dịch theo ngôn ngữ giao diện.
//  - Công thức (auto) suy từ luật Anna ghi trong bình luận (chưa có file 03 — spec OGS-250 G2): có file thì đối chiếu, lệch thì sửa ở đây.

export const SHEET06_NAME = "06 Bank Reconciliation";
/** Tên sheet file xuất của bảng B (≤ 31 ký tự). */
export const SHEET06B_SHEET_NAME = "06 Doi chieu so du thang";

export const SHEET06A_COLUMNS = [
  "Match_ID",
  "Bank_Txn_ID",
  "Doc Type",
  "Doc_ID",
  "Amount matched",
  "Ngày NH (auto)",
  "Ngày chứng từ (auto)",
  "Số chứng từ cần khớp (auto)",
  "Tổng đã khớp cho chứng từ (auto)",
  "Line Status (auto)",
  "Nguồn khớp",
  "Ghi chú",
  "Key (auto)",
] as const;
export type Sheet06AColumn = (typeof SHEET06A_COLUMNS)[number];

export const SHEET06B_TITLE = "Đối chiếu số dư theo sao kê tháng";

export const SHEET06B_COLUMNS = [
  "Tháng",
  "Opening (sao kê)",
  "Tổng ghi có (sao kê)",
  "Tổng ghi nợ (sao kê, chưa gồm phí)",
  "Closing (sao kê)",
  "Tiền vào (sheet 05)",
  "Tiền ra (sheet 05)",
  "Phí + VAT (sheet 05)",
  "Closing tính lại",
  "Chênh lệch",
] as const;
export type Sheet06BColumn = (typeof SHEET06B_COLUMNS)[number];

/** 4 cột kế toán nhập theo tháng (sửa ngay trên dòng của bảng B). */
export const SHEET06B_INPUT_COLUMNS = ["Opening (sao kê)", "Tổng ghi có (sao kê)", "Tổng ghi nợ (sao kê, chưa gồm phí)", "Closing (sao kê)"] as const;
export type MonthInputColumn = (typeof SHEET06B_INPUT_COLUMNS)[number];
export type MonthInputField = "opening" | "totalCredit" | "totalDebit" | "closing";
/** Cột nhập → trường lưu (fin_bank_month_statement). Opening / Closing được âm. */
export const MONTH_INPUT_FIELD: Record<MonthInputColumn, MonthInputField> = {
  "Opening (sao kê)": "opening",
  "Tổng ghi có (sao kê)": "totalCredit",
  "Tổng ghi nợ (sao kê, chưa gồm phí)": "totalDebit",
  "Closing (sao kê)": "closing",
};
export const SIGNED_MONTH_FIELDS: ReadonlySet<MonthInputField> = new Set<MonthInputField>(["opening", "closing"]);

export function monthInputFieldOf(col: Sheet06BColumn): MonthInputField | null {
  return (MONTH_INPUT_FIELD as Partial<Record<Sheet06BColumn, MonthInputField>>)[col] ?? null;
}

// ---------- Tham số đối soát (sheet 06) ----------

/** Sai số tiền cho phép (VND). */
export const RECON_AMOUNT_TOLERANCE = 1;
/** Sai lệch ngày cho phép (ngày). */
export const RECON_DATE_TOLERANCE_DAYS = 7;
/** Tháng có Opening (sao kê) = Số dư đầu kỳ 01/01/2026 — điểm bắt đầu Running Balance (tính lại) của sheet 05 (spec G6). */
export const RECON_OPENING_MONTH = "2026-01";

/** Doc Type: INV (hóa đơn), EXP (khoản chi), CAP (góp vốn), TD (tiền gửi kỳ hạn), OTH (khác). */
export const DOC_TYPES = ["INV", "EXP", "CAP", "TD", "OTH"] as const;
export type DocType = (typeof DOC_TYPES)[number];
/** INV / EXP phải trỏ tới hóa đơn / khoản chi có thật; CAP / TD / OTH nhập Doc_ID tự do. */
export const LINKED_DOC_TYPES: readonly DocType[] = ["INV", "EXP"];

export function isDocType(v: unknown): v is DocType {
  return typeof v === "string" && (DOC_TYPES as readonly string[]).includes(v);
}

/** Nguồn khớp — chữ của sheet. "OS (cũ)" = chuyển từ liên kết chặng thu / khoản chi → giao dịch NH. */
export const MATCH_SOURCE = { MANUAL: "Thủ công", LEGACY: "OS (cũ)" } as const;
export type MatchSourceText = (typeof MATCH_SOURCE)[keyof typeof MATCH_SOURCE];

/** Line Status (auto) của sheet 06 + Matching Status (auto) của sheet 05 — cùng 2 chữ. */
export const MATCH_STATUS = { MATCHED: "Khớp", UNMATCHED: "Chưa khớp" } as const;
export type MatchStatusText = (typeof MATCH_STATUS)[keyof typeof MATCH_STATUS];

const MS_PER_DAY = 86_400_000;

/** Số ngày giữa 2 ngày "YYYY-MM-DD" (|a − b|). */
export function dayGap(a: string, b: string): number {
  return Math.abs(Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / MS_PER_DAY));
}

/** Khoá so mã: bỏ khoảng trắng 2 đầu, chữ HOA. */
export const codeKey = (s: string) => s.trim().toUpperCase();

/** Gom chứng từ theo Doc Type + Doc_ID (không phân biệt hoa thường). */
export const docKeyOf = (docType: string, docCode: string) => `${docType}|${codeKey(docCode)}`;

/** Key (auto) của bảng A = Bank_Txn_ID | Doc_ID. */
export function matchKeyOf(bankCode: string, docCode: string): string {
  return `${bankCode}|${docCode}`;
}

/**
 * Line Status (auto): "Khớp" khi |Tổng đã khớp cho chứng từ − Số chứng từ cần khớp| ≤ 1 VÀ |Ngày NH − Ngày chứng từ| ≤ 7 ngày;
 * còn lại (kể cả thiếu số / ngày chứng từ — CAP / TD / OTH) → "Chưa khớp".
 */
export function lineStatusOf(f: { docTotal: number; docNeed: number | null; bankDate: string; docDate: string | null }): MatchStatusText {
  if (f.docNeed === null || !f.docDate) return MATCH_STATUS.UNMATCHED;
  const amountOk = Math.abs(f.docTotal - f.docNeed) <= RECON_AMOUNT_TOLERANCE;
  const dateOk = dayGap(f.bankDate, f.docDate) <= RECON_DATE_TOLERANCE_DAYS;
  return amountOk && dateOk ? MATCH_STATUS.MATCHED : MATCH_STATUS.UNMATCHED;
}

/** Matching Status (auto) của sheet 05: "Khớp" khi |Số đã khớp − (Money In + Money Out)| ≤ 1. */
export function matchingStatusOf(matched: number, moneyIn: number, moneyOut: number): MatchStatusText {
  return Math.abs(matched - (moneyIn + moneyOut)) <= RECON_AMOUNT_TOLERANCE ? MATCH_STATUS.MATCHED : MATCH_STATUS.UNMATCHED;
}

// ---------- Bảng A ----------

/** 1 dòng khớp đã đọc từ DB + dữ liệu chứng từ (ngày "YYYY-MM-DD"). */
export interface MatchSource {
  id: string;
  code: string;
  bankId: string;
  bankCode: string;
  /** Transaction Date của giao dịch NH. */
  bankDate: string;
  docType: DocType;
  /** Doc_ID: mã hóa đơn / khoản chi (đọc theo bản ghi) hoặc chữ tự do (CAP / TD / OTH). */
  docCode: string;
  /** Id hóa đơn / khoản chi (để mở chi tiết); null với CAP / TD / OTH. */
  docRecordId: string | null;
  /** Ngày hóa đơn / Expense Date; null với CAP / TD / OTH (hoặc hóa đơn chưa có ngày). */
  docDate: string | null;
  /** Tổng phải thu của hóa đơn / tổng phải trả của khoản chi (gồm VAT); null với CAP / TD / OTH. */
  docNeed: number | null;
  amount: number;
  source: string;
  note: string | null;
  /** Dòng chuyển từ liên kết cũ (legacy_ref có giá trị). */
  legacy: boolean;
}

export type Sheet06AValue = string | number | null;
export type Sheet06ARecord = Record<Sheet06AColumn, Sheet06AValue>;

export interface MatchRow extends MatchSource {
  record: Sheet06ARecord;
  lineStatus: MatchStatusText;
}

/** Tổng Amount matched theo chứng từ (Doc Type + Doc_ID). */
export function docTotals(matches: readonly Pick<MatchSource, "docType" | "docCode" | "amount">[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of matches) {
    const k = docKeyOf(x.docType, x.docCode);
    m.set(k, (m.get(k) ?? 0) + x.amount);
  }
  return m;
}

/** 13 cột của 1 dòng bảng A. `docTotal` = tổng đã khớp cho chứng từ (docTotals). */
export function sheet06ARecord(m: MatchSource, docTotal: number): Sheet06ARecord {
  return {
    Match_ID: m.code,
    Bank_Txn_ID: m.bankCode,
    "Doc Type": m.docType,
    Doc_ID: m.docCode,
    "Amount matched": m.amount,
    "Ngày NH (auto)": m.bankDate,
    "Ngày chứng từ (auto)": m.docDate,
    "Số chứng từ cần khớp (auto)": m.docNeed,
    "Tổng đã khớp cho chứng từ (auto)": docTotal,
    "Line Status (auto)": lineStatusOf({ docTotal, docNeed: m.docNeed, bankDate: m.bankDate, docDate: m.docDate }),
    "Nguồn khớp": m.source,
    "Ghi chú": m.note,
    "Key (auto)": matchKeyOf(m.bankCode, m.docCode),
  };
}

/** Dựng bảng A — giữ thứ tự đã cho (mã MAT tăng dần). Tổng đã khớp cho chứng từ tính trên TOÀN BỘ dòng đã cho. */
export function buildSheet06A(matches: readonly MatchSource[]): MatchRow[] {
  const totals = docTotals(matches);
  return matches.map((m) => {
    const record = sheet06ARecord(m, totals.get(docKeyOf(m.docType, m.docCode)) ?? 0);
    return { ...m, record, lineStatus: record["Line Status (auto)"] as MatchStatusText };
  });
}

// ---------- Bảng B ----------

export interface MonthStatementSource {
  /** "YYYY-MM". */
  month: string;
  opening: number | null;
  totalCredit: number | null;
  totalDebit: number | null;
  closing: number | null;
}

/** Giao dịch NH đủ để cộng theo tháng (ngày "YYYY-MM-DD"). */
export interface MonthTxnSource {
  date: string;
  moneyIn: number;
  moneyOut: number;
  fee: number;
  feeVat: number;
}

export type Sheet06BRecord = Record<Sheet06BColumn, string | number | null>;

export interface MonthRow {
  month: string;
  record: Sheet06BRecord;
  /** Tháng đã có dòng sao kê (đã nhập ít nhất 1 lần). */
  hasStatement: boolean;
}

/**
 * Bảng B: 1 dòng mỗi tháng có giao dịch (+ tháng đã nhập số sao kê dù chưa có giao dịch), tháng cũ trước.
 *  - Tiền vào / Tiền ra / Phí + VAT = tổng sheet 05 trong tháng.
 *  - Closing tính lại = Opening (sao kê) + Tiền vào − Tiền ra − Phí + VAT (trống khi chưa nhập Opening).
 *  - Chênh lệch = Closing (sao kê) − Closing tính lại (trống khi thiếu 1 trong 2).
 */
export function buildSheet06B(statements: readonly MonthStatementSource[], txns: readonly MonthTxnSource[]): MonthRow[] {
  const sums = new Map<string, { in: number; out: number; fee: number }>();
  for (const t of txns) {
    const month = t.date.slice(0, 7);
    const s = sums.get(month) ?? { in: 0, out: 0, fee: 0 };
    s.in += t.moneyIn;
    s.out += t.moneyOut;
    s.fee += t.fee + t.feeVat;
    sums.set(month, s);
  }
  const byMonth = new Map(statements.map((s) => [s.month, s]));
  const months = [...new Set([...sums.keys(), ...byMonth.keys()])].sort();
  return months.map((month) => {
    const s = sums.get(month) ?? { in: 0, out: 0, fee: 0 };
    const st = byMonth.get(month);
    const opening = st?.opening ?? null;
    const closing = st?.closing ?? null;
    const recalculated = opening === null ? null : opening + s.in - s.out - s.fee;
    return {
      month,
      hasStatement: !!st,
      record: {
        Tháng: month,
        "Opening (sao kê)": opening,
        "Tổng ghi có (sao kê)": st?.totalCredit ?? null,
        "Tổng ghi nợ (sao kê, chưa gồm phí)": st?.totalDebit ?? null,
        "Closing (sao kê)": closing,
        "Tiền vào (sheet 05)": s.in,
        "Tiền ra (sheet 05)": s.out,
        "Phí + VAT (sheet 05)": s.fee,
        "Closing tính lại": recalculated,
        "Chênh lệch": closing === null || recalculated === null ? null : closing - recalculated,
      },
    };
  });
}

/** 4 số đã nhập của 1 dòng bảng B (theo trường lưu). */
export function monthInputsOf(r: Sheet06BRecord): Record<MonthInputField, number | null> {
  const out = { opening: null, totalCredit: null, totalDebit: null, closing: null } as Record<MonthInputField, number | null>;
  for (const col of SHEET06B_INPUT_COLUMNS) {
    const v = r[col];
    out[MONTH_INPUT_FIELD[col]] = typeof v === "number" ? v : null;
  }
  return out;
}

// ---------- Định dạng + Xuất Excel ----------

const A_MONEY = new Set<Sheet06AColumn>(["Amount matched", "Số chứng từ cần khớp (auto)", "Tổng đã khớp cho chứng từ (auto)"]);
const A_DATE = new Set<Sheet06AColumn>(["Ngày NH (auto)", "Ngày chứng từ (auto)"]);

export function sheet06AKind(col: Sheet06AColumn): "money" | "date" | "text" {
  return A_MONEY.has(col) ? "money" : A_DATE.has(col) ? "date" : "text";
}

export function sheet06BKind(col: Sheet06BColumn): "money" | "text" {
  return col === "Tháng" ? "text" : "money";
}

/** 1 ô theo kiểu: tiền "10.000.000 ₫" (0 → "0 ₫"), ngày dd/mm/yyyy; trống → "". */
export function formatSheet06(kind: "money" | "date" | "text", v: string | number | null): string {
  if (v === null || v === "") return "";
  if (kind === "money") return typeof v === "number" ? formatMoneyVnd(v) : v;
  if (kind === "date") return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDmy(v) : String(v);
  return String(v);
}

const EXPORT_KIND = { money: "vnd", date: "date", text: "text" } as const;
const A_WIDTH: Partial<Record<Sheet06AColumn, number>> = { Match_ID: 12, Bank_Txn_ID: 16, Doc_ID: 18, "Ghi chú": 30, "Key (auto)": 34 };

export function sheet06AExportColumns(): ExportColumn[] {
  return SHEET06A_COLUMNS.map((c) => ({ header: c, kind: EXPORT_KIND[sheet06AKind(c)], width: A_WIDTH[c] }));
}

export function sheet06AExportRow(r: Sheet06ARecord): ExportValue[] {
  return SHEET06A_COLUMNS.map((c) => r[c]);
}

export function sheet06BExportColumns(): ExportColumn[] {
  return SHEET06B_COLUMNS.map((c) => ({ header: c, kind: EXPORT_KIND[sheet06BKind(c)], width: c === "Tháng" ? 10 : 20 }));
}

export function sheet06BExportRow(r: Sheet06BRecord): ExportValue[] {
  return SHEET06B_COLUMNS.map((c) => r[c]);
}

// ---------- Đọc file FO (OGS-395) ----------
// File .xlsx tải từ FO "03. OGS_FIN_Operations_Master": sheet tên bắt đầu bằng "06". Bảng A (A–M) và bảng B (Q–Z) tìm theo TÊN cột trong
// 30 hàng đầu (FO: tiêu đề ở hàng 4, dữ liệu từ hàng 5) — mỗi bảng 1 hàng tiêu đề riêng, không phụ thuộc vị trí cột. Chỉ đọc dòng có
// Match_ID (bảng A) / Tháng (bảng B). Ô công thức đọc giá trị đã tính (table-reader readXlsx). Tham số ở N–O không đọc (giữ 1 ₫ / 7 ngày).

export type Sheet06Table = readonly (readonly string[])[];

export interface Sheet06FileRow<C extends string> {
  /** Số hàng trong Excel (1 = hàng đầu). */
  line: number;
  cells: Partial<Record<C, string>>;
}

/** Cột bắt buộc có trong hàng tiêu đề (cột nhập của bảng). */
export const SHEET06A_REQUIRED: readonly Sheet06AColumn[] = ["Match_ID", "Bank_Txn_ID", "Doc Type", "Doc_ID", "Amount matched"];
export const SHEET06B_REQUIRED: readonly Sheet06BColumn[] = ["Tháng", ...SHEET06B_INPUT_COLUMNS];
/** Số dòng tối đa 1 lần nhập (mỗi bảng). */
export const SHEET06_MAX_ROWS = 5000;
const HEADER_SCAN_ROWS = 30;

/** Tên cột → cột (tên đầy đủ + tên bỏ phần trong ngoặc, vd "Opening" → "Opening (sao kê)"). */
function headerIndex<C extends string>(columns: readonly C[]): Map<string, C> {
  const m = new Map<string, C>();
  for (const c of columns) m.set(headerKey(c), c);
  for (const c of columns) {
    const short = headerKey(c.replace(/\([^)]*\)/g, ""));
    if (short && !m.has(short)) m.set(short, c);
  }
  return m;
}

const A_INDEX = headerIndex(SHEET06A_COLUMNS);
const B_INDEX = headerIndex(SHEET06B_COLUMNS);

/** Hàng tiêu đề đầu tiên (trong 30 hàng) có ĐỦ cột bắt buộc → dòng dữ liệu bên dưới có ô `keyCol` không trống. */
function readTable<C extends string>(table: Sheet06Table, index: ReadonlyMap<string, C>, required: readonly C[], keyCol: C): Sheet06FileRow<C>[] | null {
  for (let r = 0; r < Math.min(table.length, HEADER_SCAN_ROWS); r++) {
    const cols = new Map<number, C>();
    table[r].forEach((h, i) => {
      const c = index.get(headerKey(String(h ?? "")));
      if (c && ![...cols.values()].includes(c)) cols.set(i, c);
    });
    const found = new Set(cols.values());
    if (!required.every((c) => found.has(c))) continue;
    const rows: Sheet06FileRow<C>[] = [];
    for (let i = r + 1; i < table.length; i++) {
      const cells: Partial<Record<C, string>> = {};
      for (const [idx, col] of cols) cells[col] = String(table[i][idx] ?? "").trim();
      if (cells[keyCol]) rows.push({ line: i + 1, cells });
    }
    return rows;
  }
  return null;
}

export type Sheet06FileError = "missingSheet06" | "badHeader06A" | "badHeader06B" | "tooManyRows";

export type Sheet06Located =
  | { ok: true; a: Sheet06FileRow<Sheet06AColumn>[]; b: Sheet06FileRow<Sheet06BColumn>[] }
  | { ok: false; error: Sheet06FileError };

/** Đọc sheet 06 của file FO: sheet tên bắt đầu bằng "06" (vd "06 Bank Reconciliation"); thiếu sheet / thiếu tiêu đề → lỗi. */
export function locateSheet06(sheets: ReadonlyMap<string, Sheet06Table>): Sheet06Located {
  const table = [...sheets].find(([n]) => headerKey(n).startsWith("06"))?.[1];
  if (!table) return { ok: false, error: "missingSheet06" };
  const a = readTable(table, A_INDEX, SHEET06A_REQUIRED, "Match_ID");
  if (!a) return { ok: false, error: "badHeader06A" };
  const b = readTable(table, B_INDEX, SHEET06B_REQUIRED, "Tháng");
  if (!b) return { ok: false, error: "badHeader06B" };
  if (a.length > SHEET06_MAX_ROWS || b.length > SHEET06_MAX_ROWS) return { ok: false, error: "tooManyRows" };
  return { ok: true, a, b };
}

/** Ô Tháng: "2026-01", "01/2026", "1/2026", ngày (YYYY-MM-DD, dd/mm/yyyy, số ngày Excel) → "YYYY-MM". Không đọc được → null. */
export function parseSheetMonth(raw: string): string | null {
  const s = raw.trim();
  let m: RegExpExecArray | null;
  let y: number;
  let mo: number;
  if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(s))) [y, mo] = [Number(m[1]), Number(m[2])];
  else if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(s))) [y, mo] = [Number(m[2]), Number(m[1])];
  else {
    const p = parseSheetDate(s);
    if (!p.ok || !p.value) return null;
    return p.value.slice(0, 7);
  }
  return mo >= 1 && mo <= 12 ? `${y}-${String(mo).padStart(2, "0")}` : null;
}

// ---------- Form dòng khớp (nhãn = tên cột sheet 06) ----------

export const MATCH_FORM_LABEL = {
  bank: "Bank_Txn_ID",
  docType: "Doc Type",
  docCode: "Doc_ID",
  amount: "Amount matched",
  note: "Ghi chú",
} as const satisfies Record<string, Sheet06AColumn>;
