import type { ExportColumn, ExportValue } from "@/lib/finance/finance-export-model";
import { formatDmy, formatMoneyVnd, headerKey, parseSheetDate, parseSheetMoney } from "@/lib/finance/invoice-sheet03-model";
import { codeKey, matchingStatusOf } from "@/lib/finance/bank-sheet06-model";

// OGS-250 — bảng Giao dịch ngân hàng theo ĐÚNG 25 cột sheet "05 Bank Transactions" (file 03. OGS_FIN_Operations_Master).
// MỘT chỗ dùng chung cho: bảng + drawer (bank-v4-tabs.tsx — OGS-404), file Xuất Excel "Bảng đang xem" (finance-export.ts) và Nhập sao kê Excel
// (actions/finance-bank-import.ts) → 3 nơi ra cùng số. THUẦN (không DB, không giờ hệ thống). Test: bank-sheet05-model.test.ts.
//  - Tên cột giữ nguyên như sheet (Anna chốt 24/12) — không dịch theo ngôn ngữ giao diện.
//  - Cột nhập của sao kê: A, C–N (+ Bank Account nếu file có); người nhập điền Phân loại dòng tiền, Review flag, Ghi chú; còn lại OS tự tính.
//  - Giao dịch cũ (trước OGS-250): Chiều + Số tiền → Money In (Vào) / Money Out (Ra), cột còn lại = 0; ô mới để trống.
//  - Công thức (auto) suy từ luật Anna ghi trong bình luận (chưa có file 03 — spec G2): có file thì đối chiếu, lệch thì sửa ở đây.

export const SHEET05_NAME = "05 Bank Transactions";

export const SHEET05_COLUMNS = [
  "Bank_Txn_ID",
  "Bank Account (auto)",
  "Transaction Date",
  "Thời gian lệnh",
  "Reference Number",
  "Ngân hàng đối ứng",
  "TK đối ứng",
  "Tên đối ứng",
  "Description",
  "Money In",
  "Money Out",
  "Phí",
  "VAT phí",
  "Running Balance (sao kê)",
  "Running Balance (tính lại, auto)",
  "Lệch số dư (auto)",
  "Period (auto)",
  "Phân loại dòng tiền",
  "Số đã khớp (auto)",
  "Matching Status (auto)",
  "Chứng từ khớp (auto)",
  "Review flag",
  "Ghi chú",
  "Nguồn file (auto)",
  "Key (auto)",
] as const;
export type Sheet05Column = (typeof SHEET05_COLUMNS)[number];

/** Nguồn file của giao dịch tạo tay trên OS. */
export const SOURCE_FILE_OS = "OS";

const MONEY_COLS = new Set<Sheet05Column>([
  "Money In",
  "Money Out",
  "Phí",
  "VAT phí",
  "Running Balance (sao kê)",
  "Running Balance (tính lại, auto)",
  "Lệch số dư (auto)",
  "Số đã khớp (auto)",
]);

export type Sheet05Kind = "text" | "money" | "date";

export function sheet05Kind(col: Sheet05Column): Sheet05Kind {
  if (MONEY_COLS.has(col)) return "money";
  if (col === "Transaction Date") return "date";
  return "text";
}

/** Cột hiện trên thẻ điện thoại (các cột còn lại ẩn để thẻ gọn). */
export const SHEET05_MOBILE_META: ReadonlySet<Sheet05Column> = new Set<Sheet05Column>(["Transaction Date", "Tên đối ứng", "Money In", "Money Out"]);

export type Sheet05Value = string | number | null;
export type Sheet05Record = Record<Sheet05Column, Sheet05Value>;

// ---------- Tính 25 cột ----------

/** Dữ liệu 1 giao dịch NH (ngày "YYYY-MM-DD"; tiền VND). */
export interface Sheet05Source {
  id: string;
  code: string;
  date: string;
  txnTime: string | null;
  account: string | null;
  reference: string | null;
  counterBank: string | null;
  counterAccount: string | null;
  counterparty: string | null;
  content: string | null;
  /** IN | OUT. */
  direction: string;
  amount: number;
  fee: number | null;
  feeVat: number | null;
  statementBalance: number | null;
  cashflowCategory: string | null;
  reviewFlag: string | null;
  note: string | null;
  sourceFile: string | null;
}

export const moneyInOf = (s: Pick<Sheet05Source, "direction" | "amount">) => (s.direction === "IN" ? s.amount : 0);
export const moneyOutOf = (s: Pick<Sheet05Source, "direction" | "amount">) => (s.direction === "IN" ? 0 : s.amount);

/**
 * OGS-451: mức "có phí" khi đối soát giao dịch chiều Ra = Money Out + Phí + VAT phí (giao dịch thẻ: Tổng phải trả của khoản chi đã gồm phí
 * ngoại tệ). Chiều Vào / Money Out = 0 → đúng số tiền giao dịch (không cộng phí). Dùng chung trạng thái, gợi ý khớp, trần đợt chi trên 1 BNK.
 */
export function amountWithFeesOf(s: { direction: string; amount: number; fee: number | null; feeVat: number | null }): number {
  return moneyOutOf(s) > 0 ? s.amount + (s.fee ?? 0) + (s.feeVat ?? 0) : s.amount;
}

/** Chiều + Số tiền từ Money In / Money Out (một dòng chỉ có 1 trong 2). Cả 2 bằng 0 → giữ `fallback` (dòng chỉ có phí…). */
export function directionOf(moneyIn: number, moneyOut: number, fallback: "IN" | "OUT" = "OUT"): { direction: "IN" | "OUT"; amount: number } {
  if (moneyIn > 0) return { direction: "IN", amount: moneyIn };
  if (moneyOut > 0) return { direction: "OUT", amount: moneyOut };
  return { direction: fallback, amount: 0 };
}

/** Key (auto) = Transaction Date | Reference Number | Money In | Money Out — dùng để phát hiện trùng khi nhập. */
export function sheet05Key(date: string, reference: string | null, moneyIn: number, moneyOut: number): string {
  return `${date}|${(reference ?? "").trim()}|${moneyIn}|${moneyOut}`;
}

/** Thứ tự tính số dư: Transaction Date → Thời gian lệnh → mã. */
export function compareForBalance(a: Pick<Sheet05Source, "date" | "txnTime" | "code">, b: Pick<Sheet05Source, "date" | "txnTime" | "code">): number {
  return a.date.localeCompare(b.date) || (a.txnTime ?? "").localeCompare(b.txnTime ?? "") || a.code.localeCompare(b.code);
}

/** Dòng khớp của 1 giao dịch (bảng A sheet 06), theo thứ tự mã MAT. */
export interface Sheet05Match {
  amount: number;
  docCode: string;
}

/**
 * 25 cột cho MỌI giao dịch đã cho (khoá = id). Running Balance (tính lại) = số dư tính lại của dòng trước + Money In − Money Out − Phí −
 * VAT phí, theo thứ tự compareForBalance; dòng đầu tiên bắt đầu từ `opening` (Opening (sao kê) tháng 2026-01 ở bảng B; chưa nhập → 0).
 * Phải truyền ĐỦ giao dịch (không lọc ngày) để số dư đúng — lọc khi hiện.
 */
export function buildSheet05(sources: readonly Sheet05Source[], opening: number | null, matches: ReadonlyMap<string, readonly Sheet05Match[]>): Map<string, Sheet05Record> {
  const out = new Map<string, Sheet05Record>();
  let balance = opening ?? 0;
  for (const s of [...sources].sort(compareForBalance)) {
    const moneyIn = moneyInOf(s);
    const moneyOut = moneyOutOf(s);
    balance += moneyIn - moneyOut - (s.fee ?? 0) - (s.feeVat ?? 0);
    const ms = matches.get(s.id) ?? [];
    const matched = ms.reduce((sum, m) => sum + m.amount, 0);
    const docs = [...new Set(ms.map((m) => m.docCode))];
    out.set(s.id, {
      Bank_Txn_ID: s.code,
      "Bank Account (auto)": s.account,
      "Transaction Date": s.date,
      "Thời gian lệnh": s.txnTime,
      "Reference Number": s.reference,
      "Ngân hàng đối ứng": s.counterBank,
      "TK đối ứng": s.counterAccount,
      "Tên đối ứng": s.counterparty,
      Description: s.content,
      "Money In": moneyIn,
      "Money Out": moneyOut,
      Phí: s.fee,
      "VAT phí": s.feeVat,
      "Running Balance (sao kê)": s.statementBalance,
      "Running Balance (tính lại, auto)": balance,
      "Lệch số dư (auto)": s.statementBalance === null ? null : s.statementBalance - balance,
      "Period (auto)": s.date.slice(0, 7),
      "Phân loại dòng tiền": s.cashflowCategory,
      "Số đã khớp (auto)": matched,
      "Matching Status (auto)": matchingStatusOf(matched, moneyIn, moneyOut),
      "Chứng từ khớp (auto)": docs.length ? docs.join(", ") : null,
      "Review flag": s.reviewFlag,
      "Ghi chú": s.note,
      "Nguồn file (auto)": s.sourceFile,
      "Key (auto)": sheet05Key(s.date, s.reference, moneyIn, moneyOut),
    });
  }
  return out;
}

// ---------- Định dạng + Xuất Excel ----------

/** 1 ô theo kiểu cột: tiền "10.000.000 ₫" (0 → "0 ₫"), ngày dd/mm/yyyy; trống → "". */
export function formatSheet05(col: Sheet05Column, v: Sheet05Value): string {
  if (v === null || v === "") return "";
  switch (sheet05Kind(col)) {
    case "money":
      return typeof v === "number" ? formatMoneyVnd(v) : v;
    case "date":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDmy(v) : String(v);
    default:
      return String(v);
  }
}

const EXPORT_KIND = { text: "text", money: "vnd", date: "date" } as const;
const EXPORT_WIDTH: Partial<Record<Sheet05Column, number>> = {
  Bank_Txn_ID: 16,
  "Tên đối ứng": 28,
  Description: 40,
  "Chứng từ khớp (auto)": 28,
  "Ghi chú": 30,
  "Nguồn file (auto)": 24,
  "Key (auto)": 40,
};

/** Cột file xuất: tên = tên cột sheet 05; tiền "#,##0 ₫", ngày dd/mm/yyyy. */
export function sheet05ExportColumns(): ExportColumn[] {
  return SHEET05_COLUMNS.map((c) => ({ header: c, kind: EXPORT_KIND[sheet05Kind(c)], width: EXPORT_WIDTH[c] }));
}

export function sheet05ExportRow(r: Sheet05Record): ExportValue[] {
  return SHEET05_COLUMNS.map((c) => r[c]);
}

// ---------- Đọc file ----------

export type Sheet05Table = readonly (readonly string[])[];

const HEADER_INDEX: ReadonlyMap<string, Sheet05Column> = (() => {
  const m = new Map<string, Sheet05Column>();
  for (const c of SHEET05_COLUMNS) m.set(headerKey(c), c);
  // Tên rút gọn (bỏ phần trong ngoặc, vd "Bank Account", "Running Balance") — cột đầu tiên giữ tên rút gọn.
  for (const c of SHEET05_COLUMNS) {
    const short = headerKey(c.replace(/\([^)]*\)/g, ""));
    if (short && !m.has(short)) m.set(short, c);
  }
  return m;
})();

/** Số tên cột tối thiểu một hàng phải khớp để là hàng tiêu đề (gồm Transaction Date + Money In / Money Out). */
export const SHEET05_MIN_HEADERS = 5;
const HEADER_SCAN_ROWS = 30;
/** Số dòng dữ liệu tối đa 1 lần nhập. */
export const SHEET05_MAX_ROWS = 5000;

export interface Sheet05FileRow {
  /** Số hàng trong Excel (1 = hàng đầu). */
  line: number;
  cells: Partial<Record<Sheet05Column, string>>;
}

export type Sheet05Located = { ok: true; rows: Sheet05FileRow[] } | { ok: false; error: "badTemplate" | "tooManyRows" };

function rowsOfTable(table: Sheet05Table): { found: Set<Sheet05Column>; rows: Sheet05FileRow[] } | null {
  for (let r = 0; r < Math.min(table.length, HEADER_SCAN_ROWS); r++) {
    const cols = new Map<number, Sheet05Column>();
    table[r].forEach((h, i) => {
      const c = HEADER_INDEX.get(headerKey(String(h ?? "")));
      if (c && ![...cols.values()].includes(c)) cols.set(i, c);
    });
    const found = new Set(cols.values());
    if (cols.size < SHEET05_MIN_HEADERS || !found.has("Transaction Date") || !(found.has("Money In") || found.has("Money Out"))) continue;
    const rows: Sheet05FileRow[] = [];
    for (let i = r + 1; i < table.length; i++) {
      const cells: Partial<Record<Sheet05Column, string>> = {};
      let any = false;
      for (const [idx, col] of cols) {
        const v = String(table[i][idx] ?? "").trim();
        cells[col] = v;
        if (v) any = true;
      }
      if (any) rows.push({ line: i + 1, cells });
    }
    return { found, rows };
  }
  return null;
}

/**
 * Đọc file: ưu tiên sheet có tên bắt đầu bằng "05" (vd "05 Bank Transactions"); không có thì sheet ĐẦU. Hàng tiêu đề = hàng đầu tiên
 * (trong 30 hàng) khớp ≥ 5 tên cột của sheet 05, có Transaction Date và Money In / Money Out.
 */
export function locateSheet05(sheets: ReadonlyMap<string, Sheet05Table>): Sheet05Located {
  const named = [...sheets].find(([n]) => headerKey(n).startsWith("05"))?.[1];
  const table = named ?? [...sheets.values()][0];
  const read = table ? rowsOfTable(table) : null;
  if (!read) return { ok: false, error: "badTemplate" };
  if (read.rows.length > SHEET05_MAX_ROWS) return { ok: false, error: "tooManyRows" };
  return { ok: true, rows: read.rows };
}

/**
 * OGS-395 — đọc sheet 05 của file FO (Nhập từ Sheet): BẮT BUỘC có sheet tên bắt đầu bằng "05" và hàng tiêu đề có Bank_Txn_ID (FO: hàng 4).
 * Chỉ lấy dòng có Bank_Txn_ID (khoá chống trùng) — dòng chỉ có ô công thức kéo sẵn bị bỏ qua.
 */
export function locateFoSheet05(sheets: ReadonlyMap<string, Sheet05Table>): { ok: true; rows: Sheet05FileRow[] } | { ok: false; error: "missingSheet05" | "badHeader05" | "tooManyRows" } {
  const table = [...sheets].find(([n]) => headerKey(n).startsWith("05"))?.[1];
  if (!table) return { ok: false, error: "missingSheet05" };
  const read = rowsOfTable(table);
  if (!read || !read.found.has("Bank_Txn_ID")) return { ok: false, error: "badHeader05" };
  const rows = read.rows.filter((r) => (r.cells.Bank_Txn_ID ?? "").trim() !== "");
  if (rows.length > SHEET05_MAX_ROWS) return { ok: false, error: "tooManyRows" };
  return { ok: true, rows };
}

// ---------- Đọc giá trị ô ----------

type Parsed<T> = { ok: true; value: T | null } | { ok: false };

/**
 * Tiền VND ≥ 0 của sao kê: như ô tiền sheet 03, nhưng chữ "2.000" / "10,000" (1 nhóm 3 số sau dấu chấm / phẩy) là HÀNG NGHÌN — VND không
 * có số lẻ, sao kê xuất dạng chữ hay viết vậy (ô số Excel đọc ra "2000" nên không lẫn). Trống → null.
 */
export function parseBankMoney(raw: string): Parsed<number> {
  const t = raw.trim().replace(/₫|đ|vnd/gi, "").replace(/\s/g, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return { ok: true, value: Number(t.replace(/[.,]/g, "")) };
  return parseSheetMoney(raw);
}

/** Số dư (có thể âm): "-1.000.000", "(1.000.000)", số Excel. Trống → null. */
export function parseSignedMoney(raw: string): Parsed<number> {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  const neg = /^-/.test(s) || /^\(.*\)$/.test(s);
  const p = parseBankMoney(s.replace(/^-/, "").replace(/^\((.*)\)$/, "$1"));
  if (!p.ok || p.value === null) return { ok: false };
  return { ok: true, value: neg ? -p.value : p.value };
}

/** Giờ dạng phân số ngày của Excel (0.5 → "12:00:00"). */
function timeOfFraction(n: number): string {
  const secs = Math.round(n * 86_400) % 86_400;
  const p = (x: number) => String(x).padStart(2, "0");
  return `${p(Math.floor(secs / 3600))}:${p(Math.floor((secs % 3600) / 60))}:${p(secs % 60)}`;
}

/** Thời gian lệnh: chữ như sao kê; ô giờ Excel (phân số 0–1) → "HH:mm:ss". Trống → null. */
export function parseTxnTime(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^0?\.\d+$/.test(s) || s === "0") return timeOfFraction(Number(s));
  return s;
}

/**
 * Transaction Date: như ô ngày của sheet 03 (YYYY-MM-DD, dd/mm/yyyy, số ngày Excel); thêm dạng sao kê "dd/mm/yyyy hh:mm(:ss)" /
 * "YYYY-MM-DD hh:mm:ss" → tách phần giờ (dùng làm Thời gian lệnh khi ô đó trống).
 */
export function parseTxnDate(raw: string): { ok: true; value: string | null; time: string | null } | { ok: false } {
  const s = raw.trim();
  const m = /^(\S+)[ T]+(\d{1,2}:\d{2}(?::\d{2})?)$/.exec(s);
  const datePart = m ? m[1] : s;
  if (/^\d{5}\.\d+$/.test(datePart)) {
    const p = parseSheetDate(String(Math.floor(Number(datePart))));
    return p.ok ? { ok: true, value: p.value, time: timeOfFraction(Number(datePart) % 1) } : { ok: false };
  }
  const p = parseSheetDate(datePart);
  return p.ok ? { ok: true, value: p.value, time: m ? m[2] : null } : { ok: false };
}

export const textKey = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");

// ---------- Đối chiếu + kế hoạch tạo ----------

export const BANK_IMPORT_LABELS = ["NEW", "DUP", "ERROR"] as const;
export type BankImportLabel = (typeof BANK_IMPORT_LABELS)[number];

/** Mã lý do — chữ: messages components.finance.bankImport.issue.<code> ({col}, {value}). */
export type BankImportIssueCode =
  | "idTooLong"
  | "dateMissing"
  | "badDate"
  | "badMoney"
  | "bothInOut"
  | "periodLocked"
  | "textTooLong"
  | "duplicateIdInFile"
  | "duplicateKeyInFile";

export interface BankImportIssue {
  code: BankImportIssueCode;
  col: Sheet05Column;
  value?: string;
}

/** Vì sao dòng là Trùng: Bank_Txn_ID đã có, hoặc Key trùng giao dịch đã có (value = Bank_Txn_ID của giao dịch đó). */
export interface BankImportDup {
  by: "id" | "key";
  code: string;
}

export interface BankImportDiff {
  col: Sheet05Column;
  file: string;
  os: string;
}

export interface BankImportPreviewRow {
  line: number;
  /** Bank_Txn_ID trong file ("" = trống → OS tự cấp khi lưu). */
  bankTxnId: string;
  label: BankImportLabel;
  dup: BankImportDup | null;
  diffs: BankImportDiff[];
  issues: BankImportIssue[];
}

/** Giao dịch sẽ tạo (dòng Mới). code = null → tự cấp BNK-YYYY-NNNN khi lưu. */
export interface NewBankTxnPlan {
  line: number;
  code: string | null;
  key: string;
  account: string | null;
  date: string;
  txnTime: string | null;
  reference: string | null;
  counterBank: string | null;
  counterAccount: string | null;
  counterparty: string | null;
  content: string | null;
  direction: "IN" | "OUT";
  amount: number;
  fee: number | null;
  feeVat: number | null;
  statementBalance: number | null;
  cashflowCategory: string | null;
  reviewFlag: string | null;
  note: string | null;
}

export interface Sheet05Lookups {
  /** Giao dịch đã có, khoá = codeKey(Bank_Txn_ID) → 25 cột OS đang tính (chỉ các mã có trong file). */
  byCode: ReadonlyMap<string, Sheet05Record>;
  /** Key (auto) của MỌI giao dịch đã có → Bank_Txn_ID. */
  byKey: ReadonlyMap<string, string>;
  /** Tháng "YYYY-MM" đã chốt. */
  lockedMonths: ReadonlySet<string>;
}

/** OGS-395: trường ghi DB của giao dịch NH khi cập nhật dòng lệch (chỉ các cột lệch). Ngày "YYYY-MM-DD". */
export interface BankTxnPatch {
  date?: string;
  txnTime?: string | null;
  reference?: string | null;
  counterBank?: string | null;
  counterAccount?: string | null;
  counterparty?: string | null;
  content?: string | null;
  direction?: "IN" | "OUT";
  amount?: number;
  fee?: number | null;
  feeVat?: number | null;
  statementBalance?: number | null;
  cashflowCategory?: string | null;
  reviewFlag?: string | null;
  note?: string | null;
}

/** OGS-395: dòng Trùng theo Bank_Txn_ID có ô lệch → có thể cập nhật (người dùng chọn). */
export interface BankTxnUpdatePlan {
  line: number;
  /** Bank_Txn_ID trên OS. */
  code: string;
  /** Transaction Date trên OS (kiểm tháng đã chốt). */
  osDate: string;
  /** Transaction Date trong file (null = trống). */
  fileDate: string | null;
  diffs: BankImportDiff[];
  patch: BankTxnPatch;
  /** Ô của dòng đọc lỗi (tiền sai định dạng, có cả Money In lẫn Money Out…) → không cho cập nhật. */
  issues: BankImportIssue[];
}

export interface BankImportPlan {
  rows: BankImportPreviewRow[];
  creates: NewBankTxnPlan[];
  /** OGS-395: dòng Trùng theo Bank_Txn_ID có lệch (Nhập sao kê chỉ báo; Nhập từ Sheet cho chọn cập nhật). */
  updates: BankTxnUpdatePlan[];
  counts: Record<BankImportLabel, number>;
}

/** Cột lệch → trường ghi DB (Money In / Money Out tính riêng thành Chiều + Số tiền). */
const PATCH_FIELD: Partial<Record<Sheet05Column, keyof BankTxnPatch>> = {
  "Transaction Date": "date",
  "Thời gian lệnh": "txnTime",
  "Reference Number": "reference",
  "Ngân hàng đối ứng": "counterBank",
  "TK đối ứng": "counterAccount",
  "Tên đối ứng": "counterparty",
  Description: "content",
  Phí: "fee",
  "VAT phí": "feeVat",
  "Running Balance (sao kê)": "statementBalance",
  "Phân loại dòng tiền": "cashflowCategory",
  "Review flag": "reviewFlag",
  "Ghi chú": "note",
};

function patchOf(diffs: readonly BankImportDiff[], p: ParsedRow, cells: Partial<Record<Sheet05Column, string>>, existing: Sheet05Record): BankTxnPatch {
  const patch: Record<string, unknown> = {};
  for (const d of diffs) {
    const field = PATCH_FIELD[d.col];
    if (field) patch[field] = p.values[d.col] ?? null;
  }
  if (diffs.some((d) => d.col === "Money In" || d.col === "Money Out")) {
    const osIn = typeof existing["Money In"] === "number" ? existing["Money In"] : 0;
    const osOut = typeof existing["Money Out"] === "number" ? existing["Money Out"] : 0;
    const dir = directionOf("Money In" in cells ? p.moneyIn : osIn, "Money Out" in cells ? p.moneyOut : osOut, osIn > 0 ? "IN" : "OUT");
    patch.direction = dir.direction;
    patch.amount = dir.amount;
  }
  return patch as BankTxnPatch;
}

const BANK_ID_MAX = 20;
const LIMITS: Partial<Record<Sheet05Column, number>> = {
  "Bank Account (auto)": 120,
  "Thời gian lệnh": 20,
  "Reference Number": 120,
  "Ngân hàng đối ứng": 200,
  "TK đối ứng": 60,
  "Tên đối ứng": 200,
  Description: 2000,
  "Phân loại dòng tiền": 120,
  "Review flag": 120,
  "Ghi chú": 4000,
};

/** Cột nhập so với OS khi dòng Trùng theo Bank_Txn_ID (chỉ báo lệch — không ghi đè). */
const COMPARED: readonly Sheet05Column[] = [
  "Transaction Date",
  "Thời gian lệnh",
  "Reference Number",
  "Ngân hàng đối ứng",
  "TK đối ứng",
  "Tên đối ứng",
  "Description",
  "Money In",
  "Money Out",
  "Phí",
  "VAT phí",
  "Running Balance (sao kê)",
  "Phân loại dòng tiền",
  "Review flag",
  "Ghi chú",
];

function sameValue(col: Sheet05Column, file: Sheet05Value, os: Sheet05Value): boolean {
  if (sheet05Kind(col) === "money") {
    const a = typeof file === "number" ? file : 0;
    const b = typeof os === "number" ? os : 0;
    return Math.abs(a - b) <= 1;
  }
  return textKey(file === null ? "" : String(file)) === textKey(os === null ? "" : String(os));
}

const text = (v: string | undefined): string | null => {
  const s = (v ?? "").trim();
  return s ? s : null;
};

interface ParsedRow {
  values: Partial<Sheet05Record>;
  issues: BankImportIssue[];
  date: string | null;
  moneyIn: number;
  moneyOut: number;
}

function readRow(cells: Partial<Record<Sheet05Column, string>>): ParsedRow {
  const values: Partial<Sheet05Record> = {};
  const issues: BankImportIssue[] = [];
  let timeFromDate: string | null = null;
  const dateRaw = cells["Transaction Date"] ?? "";
  let date: string | null = null;
  if (!dateRaw.trim()) issues.push({ code: "dateMissing", col: "Transaction Date" });
  else {
    const p = parseTxnDate(dateRaw);
    if (!p.ok || !p.value) issues.push({ code: "badDate", col: "Transaction Date", value: dateRaw });
    else {
      date = p.value;
      timeFromDate = p.time;
    }
  }
  values["Transaction Date"] = date;
  for (const col of ["Money In", "Money Out", "Phí", "VAT phí"] as const) {
    if (!(col in cells)) continue;
    const p = parseBankMoney(cells[col] ?? "");
    if (!p.ok) issues.push({ code: "badMoney", col, value: cells[col] });
    else values[col] = p.value;
  }
  if ("Running Balance (sao kê)" in cells) {
    const p = parseSignedMoney(cells["Running Balance (sao kê)"] ?? "");
    if (!p.ok) issues.push({ code: "badMoney", col: "Running Balance (sao kê)", value: cells["Running Balance (sao kê)"] });
    else values["Running Balance (sao kê)"] = p.value;
  }
  values["Thời gian lệnh"] = parseTxnTime(cells["Thời gian lệnh"] ?? "") ?? timeFromDate;
  for (const col of ["Bank Account (auto)", "Reference Number", "Ngân hàng đối ứng", "TK đối ứng", "Tên đối ứng", "Description", "Phân loại dòng tiền", "Review flag", "Ghi chú"] as const) {
    if (col in cells) values[col] = text(cells[col]);
  }
  for (const [col, max] of Object.entries(LIMITS) as [Sheet05Column, number][]) {
    const v = values[col];
    if (typeof v === "string" && v.length > max) issues.push({ code: "textTooLong", col, value: String(max) });
  }
  const moneyIn = typeof values["Money In"] === "number" ? values["Money In"] : 0;
  const moneyOut = typeof values["Money Out"] === "number" ? values["Money Out"] : 0;
  if (moneyIn > 0 && moneyOut > 0) issues.push({ code: "bothInOut", col: "Money Out" });
  return { values, issues, date, moneyIn, moneyOut };
}

/**
 * Đối chiếu các dòng file sao kê với OS (spec OGS-250 mục 9):
 *  - Trùng: Bank_Txn_ID đã có, hoặc Key trùng giao dịch đã có → không ghi đè (dòng Trùng theo mã thì liệt kê ô lệch để xem).
 *  - Lỗi: thiếu / sai Transaction Date, tiền sai định dạng, có cả Money In lẫn Money Out, chữ quá dài, kỳ đã khóa, Bank_Txn_ID hoặc Key
 *    trùng nhau trong file (cả 2 dòng), Bank_Txn_ID dài quá 20 ký tự. Có dòng Lỗi → không lưu cả file (action kiểm).
 *  - Còn lại: Mới → tạo (Bank_Txn_ID trống → tự cấp mã khi lưu).
 */
export function planSheet05Import(fileRows: readonly Sheet05FileRow[], lk: Sheet05Lookups): BankImportPlan {
  const parsed = fileRows.map((r) => ({ r, p: readRow(r.cells) }));
  const idCount = new Map<string, number>();
  const keyCount = new Map<string, number>();
  const keyOf = (p: ParsedRow) => (p.date ? sheet05Key(p.date, (p.values["Reference Number"] as string | null) ?? null, p.moneyIn, p.moneyOut) : null);
  for (const { r, p } of parsed) {
    const id = codeKey(r.cells.Bank_Txn_ID ?? "");
    if (id) idCount.set(id, (idCount.get(id) ?? 0) + 1);
    const k = keyOf(p);
    if (k) keyCount.set(k, (keyCount.get(k) ?? 0) + 1);
  }
  const rows: BankImportPreviewRow[] = [];
  const creates: NewBankTxnPlan[] = [];
  const updates: BankTxnUpdatePlan[] = [];
  for (const { r, p } of parsed) {
    const bankTxnId = (r.cells.Bank_Txn_ID ?? "").trim();
    const id = codeKey(bankTxnId);
    const key = keyOf(p);
    const existing = id ? lk.byCode.get(id) : undefined;
    const keyHit = key ? lk.byKey.get(key) : undefined;
    if (existing || keyHit) {
      const diffs: BankImportDiff[] = [];
      if (existing) {
        for (const col of COMPARED) {
          if (!(col in r.cells) && col !== "Transaction Date") continue;
          const fileValue = p.values[col] ?? null;
          if (col === "Transaction Date" && fileValue === null) continue;
          if (!sameValue(col, fileValue, existing[col])) diffs.push({ col, file: formatSheet05(col, fileValue), os: formatSheet05(col, existing[col]) });
        }
      }
      const dup: BankImportDup = existing ? { by: "id", code: String(existing.Bank_Txn_ID) } : { by: "key", code: keyHit! };
      rows.push({ line: r.line, bankTxnId, label: "DUP", dup, diffs, issues: [] });
      if (existing && diffs.length > 0) {
        updates.push({
          line: r.line,
          code: String(existing.Bank_Txn_ID),
          osDate: String(existing["Transaction Date"]),
          fileDate: p.date,
          diffs,
          patch: patchOf(diffs, p, r.cells, existing),
          issues: p.issues,
        });
      }
      continue;
    }
    const issues = [...p.issues];
    if (bankTxnId.length > BANK_ID_MAX) issues.unshift({ code: "idTooLong", col: "Bank_Txn_ID", value: String(BANK_ID_MAX) });
    if (id && (idCount.get(id) ?? 0) > 1) issues.push({ code: "duplicateIdInFile", col: "Bank_Txn_ID", value: bankTxnId });
    if (key && (keyCount.get(key) ?? 0) > 1) issues.push({ code: "duplicateKeyInFile", col: "Key (auto)", value: key });
    if (p.date && lk.lockedMonths.has(p.date.slice(0, 7))) issues.push({ code: "periodLocked", col: "Transaction Date", value: p.date.slice(0, 7) });
    if (issues.length > 0 || !p.date || !key) {
      rows.push({ line: r.line, bankTxnId, label: "ERROR", dup: null, diffs: [], issues });
      continue;
    }
    const v = p.values;
    const str = (col: Sheet05Column) => (typeof v[col] === "string" ? (v[col] as string) : null);
    const numOrNull = (col: Sheet05Column) => (typeof v[col] === "number" ? (v[col] as number) : null);
    const dir = directionOf(p.moneyIn, p.moneyOut, "OUT");
    creates.push({
      line: r.line,
      code: bankTxnId || null,
      key,
      account: str("Bank Account (auto)"),
      date: p.date,
      txnTime: str("Thời gian lệnh"),
      reference: str("Reference Number"),
      counterBank: str("Ngân hàng đối ứng"),
      counterAccount: str("TK đối ứng"),
      counterparty: str("Tên đối ứng"),
      content: str("Description"),
      direction: dir.direction,
      amount: dir.amount,
      fee: numOrNull("Phí"),
      feeVat: numOrNull("VAT phí"),
      statementBalance: numOrNull("Running Balance (sao kê)"),
      cashflowCategory: str("Phân loại dòng tiền"),
      reviewFlag: str("Review flag"),
      note: str("Ghi chú"),
    });
    rows.push({ line: r.line, bankTxnId, label: "NEW", dup: null, diffs: [], issues: [] });
  }
  const counts = { NEW: 0, DUP: 0, ERROR: 0 };
  for (const row of rows) counts[row.label]++;
  return { rows, creates, updates, counts };
}

/** Số thứ tự của mã BNK-YYYY-NNNN (để đẩy bộ đếm BNK lên, tránh cấp trùng mã đã nhập). Không đúng mẫu → null. */
export function bankSeqOf(code: string): number | null {
  const m = /^BNK-\d{4}-(\d{1,9})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}

// ---------- Form Thêm / Sửa (nhãn = tên cột sheet 05) ----------

/** Trường của form giao dịch → tên cột sheet 05 làm nhãn (A, C–N, Phân loại dòng tiền, Review flag, Ghi chú — spec mục 7). */
export const BANK_FORM_LABEL = {
  code: "Bank_Txn_ID",
  date: "Transaction Date",
  txnTime: "Thời gian lệnh",
  reference: "Reference Number",
  counterBank: "Ngân hàng đối ứng",
  counterAccount: "TK đối ứng",
  counterparty: "Tên đối ứng",
  content: "Description",
  moneyIn: "Money In",
  moneyOut: "Money Out",
  fee: "Phí",
  feeVat: "VAT phí",
  statementBalance: "Running Balance (sao kê)",
  cashflowCategory: "Phân loại dòng tiền",
  reviewFlag: "Review flag",
  note: "Ghi chú",
} as const satisfies Record<string, Sheet05Column>;
