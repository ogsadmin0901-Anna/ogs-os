import { daysOverdue as daysOverdueOf, exVatFromGross, withVat } from "@/lib/finance/finance-formulas";
import { DEFAULT_VAT_RATE, PAYMENT_METHODS, REVENUE_TYPE_LABEL, REVENUE_TYPES, legReachesOgs, type PaymentMethod, type RevenueType } from "@/lib/finance/finance-catalog";
import { formatVnd } from "@/lib/finance/finance-format";
import { parseDateOnly } from "@/lib/date-only";
import type { ExportColumn, ExportValue } from "@/lib/finance/finance-export-model";

// OGS-249 — bảng Hóa đơn theo ĐÚNG 27 cột sheet "03 Revenue & Invoice" (file 03. OGS_FIN_Operations_Master, tiêu đề hàng 4).
// MỘT chỗ dùng chung cho: drawer chi tiết hóa đơn (invoice-drawer.tsx — OGS-402; bảng chỉ còn 12 cột V4), file Xuất Excel "Bảng đang xem" (finance-export.ts) và Nhập Excel có
// đối chiếu (actions/finance-invoice-import.ts) → 3 nơi ra cùng số. THUẦN (không DB, không giờ hệ thống). Test: invoice-sheet03-model.test.ts.
//  - Tên cột giữ nguyên tiếng Anh như sheet (Anna chốt 24/12) — không dịch theo ngôn ngữ giao diện; giá trị chữ (Payment Status,
//    Revenue Type, Hình thức thu, Bank match, Nguồn dữ liệu) cũng theo chữ của sheet.
//  - Cột "(auto)" + Collected Amount / Collected Date: OS tự tính, khi nhập vẫn đối chiếu. OGS-439: Collected Amount > 0 + Collected Date →
//    tạo 1 lần thu (chặng về OGS) cho hóa đơn CHƯA có lần thu nào, nối giao dịch NH khi tìm được đúng 1 giao dịch (planCollection).
//  - OGS-439: hóa đơn đã có mà Invoice Total của file khác → cập nhật số tiền khi kỳ chưa khóa (chỉ ô tiền), kỳ khóa chỉ cảnh báo.
//  - Account_Code (auto): để trống tới khi kế toán chốt bảng mã (Giả định G3) — không đối chiếu.

export const SHEET03_NAME = "03 Revenue & Invoice";

export const SHEET03_COLUMNS = [
  "Invoice_ID",
  "Contract_ID",
  "Customer_ID",
  "Project_ID",
  "Khách hàng (auto)",
  "Revenue Type",
  "Account_Code (auto)",
  "Đợt",
  "Số / link hóa đơn",
  "Invoice Date",
  "Service Period (YYYY-MM)",
  "Revenue Recognition Date",
  "Period (auto)",
  "VAT %",
  "Invoice Total (gồm VAT)",
  "Revenue Amount (chưa VAT, auto)",
  "VAT Amount (auto)",
  "Due Date",
  "Collected Amount",
  "Collected Date",
  "Outstanding (auto)",
  "Days Overdue (auto)",
  "Payment Status (auto)",
  "Bank match (auto)",
  "Ghi chú",
  "Nguồn dữ liệu",
  "Hình thức thu",
] as const;
export type Sheet03Column = (typeof SHEET03_COLUMNS)[number];

/** Ghi chú dưới bảng — đúng chữ đầu sheet 03 (Giả định G5). */
export const SHEET03_NOTE =
  "Mỗi dòng là một đợt hóa đơn/thanh toán. Doanh thu ghi nhận theo Revenue Recognition Date, tách khỏi ngày hóa đơn và ngày thu tiền. Dự án PMAX: số tiền là phần PMAX chuyển cho OGS.";

/** Nguồn dữ liệu của hóa đơn (cột fin_invoice.data_source). Hóa đơn cũ NULL. */
export const DATA_SOURCE_OS = "OS";
export const DATA_SOURCE_EXCEL = "Nhập Excel";

/** Bank match (auto): mọi lần thu (chặng có đích OGS) đã nối giao dịch NH chiều Vào (Giả định G8). */
export const BANK_MATCH_TEXT = "Khớp NH";

/** Payment Status (auto) — chữ của sheet 03 (spec mục 6, cột 23). */
export const SHEET03_STATUS = {
  PAID: "Đã thu đủ",
  PARTIAL: "Thu một phần",
  OVERDUE: "Quá hạn",
  UNPAID: "Chưa thu",
} as const;
export type Sheet03Status = (typeof SHEET03_STATUS)[keyof typeof SHEET03_STATUS];

/** Hình thức thu — chữ của sheet (= common.finPaymentMethod bản VI). */
export const PAYMENT_METHOD_TEXT: Record<PaymentMethod, string> = {
  TRANSFER: "Chuyển khoản",
  OFFSET: "Cấn trừ",
  ACCEPTANCE_DEDUCTION: "Giảm trừ theo nghiệm thu",
  DEPOSIT: "Đặt cọc",
};

/** Kiểu ô: money = số VND; date = "YYYY-MM-DD"; vat = % (8 = 8%); int = số nguyên; text. */
export type Sheet03Kind = "text" | "money" | "date" | "vat" | "int";

const MONEY_COLS = new Set<Sheet03Column>([
  "Invoice Total (gồm VAT)",
  "Revenue Amount (chưa VAT, auto)",
  "VAT Amount (auto)",
  "Collected Amount",
  "Outstanding (auto)",
]);
const DATE_COLS = new Set<Sheet03Column>(["Invoice Date", "Revenue Recognition Date", "Due Date", "Collected Date"]);

export function sheet03Kind(col: Sheet03Column): Sheet03Kind {
  if (MONEY_COLS.has(col)) return "money";
  if (DATE_COLS.has(col)) return "date";
  if (col === "VAT %") return "vat";
  if (col === "Days Overdue (auto)") return "int";
  return "text";
}

/** Cột OS tự tính (+ Collected Amount / Collected Date) — khi nhập chỉ đối chiếu, kể cả với dòng Mới. */
export const SHEET03_COMPUTED: ReadonlySet<Sheet03Column> = new Set<Sheet03Column>([
  ...SHEET03_COLUMNS.filter((c) => c.endsWith("(auto)") || c.includes(", auto)")),
  "Collected Amount",
  "Collected Date",
]);

/** Cột hiện trên thẻ điện thoại của bảng (các cột còn lại ẩn để thẻ gọn). */
export const SHEET03_MOBILE_META: ReadonlySet<Sheet03Column> = new Set<Sheet03Column>([
  "Khách hàng (auto)",
  "Invoice Date",
  "Invoice Total (gồm VAT)",
  "Outstanding (auto)",
]);

/** Không đối chiếu khi nhập: Account_Code (auto) (chưa có bảng mã — G3). */
export const SHEET03_NOT_COMPARED: ReadonlySet<Sheet03Column> = new Set<Sheet03Column>(["Account_Code (auto)"]);

export type Sheet03Value = string | number | null;
export type Sheet03Record = Record<Sheet03Column, Sheet03Value>;

// ---------- Tính 27 cột ----------

/** Lần thu (chặng) của hóa đơn — đủ để tính Collected Date / Bank match. */
export interface Sheet03Leg {
  route: string;
  /** "YYYY-MM-DD". */
  date: string;
  /** Chiều của giao dịch NH được nối; null = chưa nối. */
  bankDirection: string | null;
}

/** Collected Date = ngày lần thu gần nhất trong các lần được tính "Đã thu" (đích OGS + nối NH chiều Vào) — Giả định G7. */
export function collectedDateOf(legs: readonly Sheet03Leg[]): string | null {
  let last: string | null = null;
  for (const l of legs) if (legReachesOgs(l.route) && l.bankDirection === "IN" && (!last || l.date > last)) last = l.date;
  return last;
}

/** Bank match: có lần thu về OGS và mọi lần đó đã nối giao dịch NH chiều Vào. */
export function bankMatchedOf(legs: readonly Sheet03Leg[]): boolean {
  const ogs = legs.filter((l) => legReachesOgs(l.route));
  return ogs.length > 0 && ogs.every((l) => l.bankDirection === "IN");
}

/** Revenue Amount (chưa VAT) = Invoice Total ÷ (1 + VAT %), làm tròn đồng. */
export function revenueAmountOf(total: number, vatRate: number): number {
  return Math.round((total * 100) / (100 + vatRate));
}

/** Period (auto) = "YYYY-MM" theo Revenue Recognition Date; trống thì theo Invoice Date; cả 2 trống → null. */
export function periodOf(revenueRecognitionDate: string | null, issueDate: string | null): string | null {
  const d = revenueRecognitionDate ?? issueDate;
  return d ? d.slice(0, 7) : null;
}

/**
 * Payment Status (auto) theo sheet 03, xét lần lượt: Outstanding ≤ 0 → Đã thu đủ · đã thu một phần → Thu một phần · chưa thu và quá hạn →
 * Quá hạn · còn lại → Chưa thu.
 */
export function sheet03StatusOf(f: { outstanding: number; collected: number; daysOverdue: number }): Sheet03Status {
  if (f.outstanding <= 0) return SHEET03_STATUS.PAID;
  if (f.collected > 0) return SHEET03_STATUS.PARTIAL;
  if (f.daysOverdue > 0) return SHEET03_STATUS.OVERDUE;
  return SHEET03_STATUS.UNPAID;
}

/** Dữ liệu 1 hóa đơn cần cho 27 cột (InvoiceRow có đủ các trường này). Ngày = "YYYY-MM-DD". */
export interface Sheet03Source {
  code: string;
  contractCode: string | null;
  customerCode: string | null;
  customerOnlyName: string | null;
  projectCode: string | null;
  revenueType: RevenueType;
  installment: string | null;
  invoiceNo: string | null;
  docUrl: string | null;
  issueDate: string | null;
  servicePeriod: string | null;
  revenueRecognitionDate: string | null;
  vatRate: number;
  /** Invoice Total (gồm VAT). */
  gross: number;
  dueDate: string | null;
  /** Collected Amount = tổng các lần thu được tính "Đã thu". */
  received: number;
  collectedDate: string | null;
  /** Days Overdue — đã tính theo hôm nay (finance-formulas daysOverdue). */
  daysOverdue: number;
  bankMatched: boolean;
  note: string | null;
  dataSource: string | null;
  paymentMethod: PaymentMethod | null;
  /** OGS-412: Contract_ID gốc của file khi Nhập Excel mà OS chưa có hợp đồng — hiện ở ô Contract_ID khi hóa đơn chưa gắn hợp đồng. */
  sourceContractCode?: string | null;
  /** OGS-446: Project_ID gốc của file khi Nhập Excel mà OS chưa có dự án — hiện ở ô Project_ID khi hóa đơn chưa gắn dự án. */
  sourceProjectCode?: string | null;
}

/** Số / link hóa đơn: số hóa đơn; chưa có số thì link chứng từ. */
export function invoiceRefOf(invoiceNo: string | null, docUrl: string | null): string | null {
  return invoiceNo || docUrl || null;
}

export function sheet03Record(s: Sheet03Source): Sheet03Record {
  const revenue = revenueAmountOf(s.gross, s.vatRate);
  const outstanding = s.gross - s.received;
  return {
    Invoice_ID: s.code,
    Contract_ID: s.contractCode ?? s.sourceContractCode ?? null,
    Customer_ID: s.customerCode,
    Project_ID: s.projectCode ?? s.sourceProjectCode ?? null,
    "Khách hàng (auto)": s.customerOnlyName,
    "Revenue Type": REVENUE_TYPE_LABEL[s.revenueType],
    "Account_Code (auto)": null,
    Đợt: s.installment,
    "Số / link hóa đơn": invoiceRefOf(s.invoiceNo, s.docUrl),
    "Invoice Date": s.issueDate,
    "Service Period (YYYY-MM)": s.servicePeriod,
    "Revenue Recognition Date": s.revenueRecognitionDate,
    "Period (auto)": periodOf(s.revenueRecognitionDate, s.issueDate),
    "VAT %": s.vatRate,
    "Invoice Total (gồm VAT)": s.gross,
    "Revenue Amount (chưa VAT, auto)": revenue,
    "VAT Amount (auto)": s.gross - revenue,
    "Due Date": s.dueDate,
    "Collected Amount": s.received,
    "Collected Date": s.collectedDate,
    "Outstanding (auto)": outstanding,
    "Days Overdue (auto)": s.daysOverdue,
    "Payment Status (auto)": sheet03StatusOf({ outstanding, collected: s.received, daysOverdue: s.daysOverdue }),
    "Bank match (auto)": s.bankMatched ? BANK_MATCH_TEXT : null,
    "Ghi chú": s.note,
    "Nguồn dữ liệu": s.dataSource,
    "Hình thức thu": s.paymentMethod ? PAYMENT_METHOD_TEXT[s.paymentMethod] : null,
  };
}

// ---------- Xuất Excel (đúng 27 cột, cùng thứ tự) ----------

const EXPORT_KIND = { text: "text", money: "vnd", date: "date", vat: "ratio", int: "number" } as const;
const EXPORT_WIDTH: Partial<Record<Sheet03Column, number>> = {
  Invoice_ID: 16,
  "Khách hàng (auto)": 28,
  "Số / link hóa đơn": 22,
  "Service Period (YYYY-MM)": 14,
  "Ghi chú": 30,
  "Hình thức thu": 20,
};

/** Cột file xuất: tên = tên cột sheet 03; tiền "#,##0 ₫", ngày dd/mm/yyyy, VAT % dạng 8.0%. */
export function sheet03ExportColumns(): ExportColumn[] {
  return SHEET03_COLUMNS.map((c) => ({ header: c, kind: EXPORT_KIND[sheet03Kind(c)], width: EXPORT_WIDTH[c] }));
}

/** 1 dòng file xuất — VAT % ghi tỉ lệ (8 → 0.08) để ô % hiện 8.0%. */
export function sheet03ExportRow(r: Sheet03Record): ExportValue[] {
  return SHEET03_COLUMNS.map((c) => {
    const v = r[c];
    return sheet03Kind(c) === "vat" && typeof v === "number" ? v / 100 : v;
  });
}

// ---------- Định dạng hiển thị (bảng + màn xem trước) ----------

/** 86400000 → "86.400.000 ₫"; 0 → "0 ₫". */
export function formatMoneyVnd(n: number): string {
  return `${formatVnd(n, "vi")} ₫`;
}

/** 8 → "8.0%". */
export function formatVatPercent(rate: number): string {
  return `${rate.toFixed(1)}%`;
}

/** "2026-12-24" → "24/12/2026". */
export function formatDmy(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** 1 ô theo kiểu cột — trống → "". */
export function formatSheet03(col: Sheet03Column, v: Sheet03Value): string {
  if (v === null || v === "") return "";
  switch (sheet03Kind(col)) {
    case "money":
      return typeof v === "number" ? formatMoneyVnd(v) : v;
    case "date":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDmy(v) : String(v);
    case "vat":
      return typeof v === "number" ? formatVatPercent(v) : v;
    default:
      return String(v);
  }
}

// ---------- Đọc file ----------

export type Sheet03Table = readonly (readonly string[])[];

/** Khoá so tên cột: bỏ dấu, thường, chỉ giữ chữ + số ("Khách hàng (auto)" → "khachhangauto"). */
export function headerKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const HEADER_INDEX: ReadonlyMap<string, Sheet03Column> = (() => {
  const m = new Map<string, Sheet03Column>();
  for (const c of SHEET03_COLUMNS) m.set(headerKey(c), c);
  // Tên rút gọn (bỏ phần trong ngoặc) — chỉ khi không trùng tên cột khác.
  for (const c of SHEET03_COLUMNS) {
    const short = headerKey(c.replace(/\([^)]*\)/g, ""));
    if (short && !m.has(short)) m.set(short, c);
  }
  return m;
})();

/** Số tên cột tối thiểu một hàng phải khớp để là hàng tiêu đề (gồm Invoice_ID). */
export const SHEET03_MIN_HEADERS = 15;
/** Số hàng đầu sheet được dò tìm hàng tiêu đề (sheet 03 để tiêu đề ở hàng 4). */
const HEADER_SCAN_ROWS = 30;
/** Số dòng dữ liệu tối đa 1 lần nhập. */
export const SHEET03_MAX_ROWS = 3000;

export interface Sheet03FileRow {
  /** Số hàng trong Excel (1 = hàng đầu). */
  line: number;
  cells: Partial<Record<Sheet03Column, string>>;
}

export type Sheet03Located = { ok: true; rows: Sheet03FileRow[] } | { ok: false; error: "badTemplate" | "tooManyRows" };

/** Tìm hàng tiêu đề trong 1 sheet → các dòng dữ liệu (bỏ dòng trống hoàn toàn). null = không có hàng tiêu đề khớp. */
function rowsOfTable(table: Sheet03Table): Sheet03FileRow[] | null {
  for (let r = 0; r < Math.min(table.length, HEADER_SCAN_ROWS); r++) {
    const cols = new Map<number, Sheet03Column>();
    table[r].forEach((h, i) => {
      const c = HEADER_INDEX.get(headerKey(String(h ?? "")));
      if (c && ![...cols.values()].includes(c)) cols.set(i, c);
    });
    if (cols.size < SHEET03_MIN_HEADERS || ![...cols.values()].includes("Invoice_ID")) continue;
    const rows: Sheet03FileRow[] = [];
    for (let i = r + 1; i < table.length; i++) {
      const cells: Partial<Record<Sheet03Column, string>> = {};
      let any = false;
      for (const [idx, col] of cols) {
        const v = String(table[i][idx] ?? "").trim();
        cells[col] = v;
        if (v) any = true;
      }
      if (any) rows.push({ line: i + 1, cells });
    }
    return rows;
  }
  return null;
}

/**
 * Đọc file: ưu tiên sheet tên "03 Revenue & Invoice" (so không dấu, không hoa thường); không có thì sheet ĐẦU. Hàng tiêu đề = hàng đầu
 * tiên (trong 30 hàng) khớp ≥ 15 tên cột, có Invoice_ID.
 */
export function locateSheet03(sheets: ReadonlyMap<string, Sheet03Table>): Sheet03Located {
  const want = headerKey(SHEET03_NAME);
  const named = [...sheets].find(([n]) => headerKey(n) === want)?.[1];
  const table = named ?? [...sheets.values()][0];
  const rows = table ? rowsOfTable(table) : null;
  if (!rows) return { ok: false, error: "badTemplate" };
  if (rows.length > SHEET03_MAX_ROWS) return { ok: false, error: "tooManyRows" };
  return { ok: true, rows };
}

// ---------- Đọc giá trị ô ----------

type Parsed<T> = { ok: true; value: T | null } | { ok: false };

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

/** Ngày: "YYYY-MM-DD", "d/m/yyyy" (dd/mm/yyyy), hoặc số ngày kiểu Excel (ô định dạng General). Trống → null. */
export function parseSheetDate(raw: string): Parsed<string> {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  let ymd: string | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) ymd = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) ymd = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  else if (/^\d{5}(\.0+)?$/.test(s)) ymd = new Date(EXCEL_EPOCH + Number(s) * 86_400_000).toISOString().slice(0, 10);
  return ymd && parseDateOnly(ymd) ? { ok: true, value: ymd } : { ok: false };
}

/** Tiền VND: số (kể cả "86.400.000 ₫", "86,400,000") — không âm, làm tròn đồng. Trống → null. */
export function parseSheetMoney(raw: string): Parsed<number> {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) {
    const n = Math.round(Number(s));
    return Number.isFinite(n) && n >= 0 ? { ok: true, value: n } : { ok: false };
  }
  const t = s.replace(/₫|đ|vnd/gi, "").replace(/\s/g, "");
  if (!/^\d{1,3}([.,]\d{3})+$|^\d+$/.test(t)) return { ok: false };
  return { ok: true, value: Number(t.replace(/[.,]/g, "")) };
}

/** VAT %: "8.0%", "8%", "8,0 %", 8, hoặc tỉ lệ 0.08 (ô định dạng %). 0–100, tối đa 2 số lẻ. Trống → null. */
export function parseSheetVat(raw: string): Parsed<number> {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  const pct = s.endsWith("%");
  const n = Number(s.replace(/%$/, "").trim().replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return { ok: false };
  const rate = Math.round((pct || n > 1 ? n : n * 100) * 100) / 100;
  return rate <= 100 ? { ok: true, value: rate } : { ok: false };
}

/** Số nguyên ≥ 0 (Days Overdue). Trống → null. */
export function parseSheetInt(raw: string): Parsed<number> {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? { ok: true, value: n } : { ok: false };
}

/** Service Period / Period: "YYYY-MM", "YYYY-MM-DD" (ô ngày) hoặc "MM/YYYY" → "YYYY-MM"; chữ khác → null. */
export function normalizeMonth(raw: string): string | null {
  const s = raw.trim();
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})(-\d{1,2})?$/.exec(s))) {
    const mm = Number(m[2]);
    return mm >= 1 && mm <= 12 ? `${m[1]}-${String(mm).padStart(2, "0")}` : null;
  }
  if ((m = /^(\d{1,2})[/.-](\d{4})$/.exec(s))) {
    const mm = Number(m[1]);
    return mm >= 1 && mm <= 12 ? `${m[2]}-${String(mm).padStart(2, "0")}` : null;
  }
  return null;
}

const textKey = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");

/**
 * OGS-432: loại nhận theo CHỮ ĐẦU (không phân biệt hoa thường, bỏ khoảng trắng thừa): "Dịch vụ …" (vd "Dịch vụ Tháng 11", "Dịch vụ Tháng
 * 12-fixed fee") → Dịch vụ; "Đặt cọc …" / "Deposit …" → Đặt cọc. Chữ khác không đoán.
 */
const REVENUE_TYPE_PREFIXES: readonly (readonly [string, RevenueType])[] = [
  ["dịch vụ", "REVENUE"],
  ["đặt cọc", "DEPOSIT"],
  ["deposit", "DEPOSIT"],
];

/**
 * Revenue Type: chữ của sheet (Dịch vụ, Đặt cọc…) hoặc mã (REVENUE…) — khớp đúng chữ trước; OGS-432: không khớp thì nhận theo chữ đầu
 * (REVENUE_TYPE_PREFIXES). Không khớp → null (vd "Stragetic Plan").
 */
export function parseRevenueType(raw: string): RevenueType | null {
  const k = textKey(raw);
  if (!k) return null;
  const exact = REVENUE_TYPES.find((t) => textKey(REVENUE_TYPE_LABEL[t]) === k || t.toLowerCase() === k);
  if (exact) return exact;
  return REVENUE_TYPE_PREFIXES.find(([prefix]) => k.startsWith(prefix))?.[1] ?? null;
}

/** Hình thức thu: chữ của sheet hoặc mã. Không khớp → null. */
export function parsePaymentMethod(raw: string): PaymentMethod | null {
  const k = textKey(raw);
  return PAYMENT_METHODS.find((t) => textKey(PAYMENT_METHOD_TEXT[t]) === k || t.toLowerCase() === k) ?? null;
}

// ---------- Đối chiếu + kế hoạch tạo ----------

/** OGS-412: WARN = Cảnh báo — dòng Mới vẫn được tạo khi Xác nhận nhưng có điểm cần xem (không gắn khách / hợp đồng). */
export const IMPORT_LABELS = ["NEW", "WARN", "MATCH", "DIFF", "ERROR"] as const;
export type ImportLabel = (typeof IMPORT_LABELS)[number];
/** Nhãn của dòng sẽ được tạo khi Xác nhận. */
export const isCreateLabel = (l: ImportLabel): boolean => l === "NEW" || l === "WARN";

/**
 * OGS-412 — mã lý do Cảnh báo (không chặn tạo / đối chiếu) — chữ: messages components.finance.invoiceImport.warn.<code> ({col}, {value}).
 *  - customerBlankFinancial / customerNotFoundFinancial: dòng Thu nhập tài chính không có / không tìm thấy Customer_ID → không gắn khách.
 *  - contractNotLinked: dòng Mới, Contract_ID chưa có trên OS → tạo không gắn hợp đồng, giữ mã gốc.
 *  - contractNotFound: hóa đơn đã có, Contract_ID chưa có trên OS → chỉ đối chiếu.
 *  - OGS-446 projectNotLinked: dòng Mới, Project_ID chưa có trên OS mà Customer_ID tìm được → tạo không gắn dự án, giữ mã gốc (sourceProjectCode).
 *  - OGS-446 projectNotFoundExisting: hóa đơn đã có, Project_ID chưa có trên OS (khách tìm được) → chỉ đối chiếu.
 *  - OGS-446 revenueTypeKept: hóa đơn đã có mà Loại thu trên OS khác file → KHÔNG ghi đè (G3), báo để Finance sửa tay nếu cần.
 */
export type ImportWarningCode =
  | "customerBlankFinancial"
  | "customerNotFoundFinancial"
  | "contractNotLinked"
  | "contractNotFound"
  // OGS-446:
  | "projectNotLinked"
  | "projectNotFoundExisting"
  | "revenueTypeKept"
  // OGS-439:
  | "dueBeforeIssue"
  | "collectedNoDate"
  | "collectionNotLinked"
  | "collectionTotalDiff"
  | "collectionOverGross"
  | "collectionHeld"
  | "collectionPeriodLocked"
  | "amountChanged"
  | "amountChangedLocked";

export interface ImportWarning {
  code: ImportWarningCode;
  col: Sheet03Column;
  value?: string;
  /** OGS-439: cặp số tiền [cũ / OS, mới / file] của cảnh báo số tiền (collectionTotalDiff, collectionOverGross, amountChanged*). */
  amounts?: readonly [number, number];
}

/** Mã lý do Lỗi — chữ: messages components.finance.invoiceImport.issue.<code> ({col}, {value}, {month}). */
export type ImportIssueCode =
  | "missingInvoiceId"
  | "invoiceIdTooLong"
  | "duplicateInFile"
  | "customerMissing"
  | "customerNotFound"
  | "customerAmbiguous"
  | "projectNotFound"
  | "projectAmbiguous"
  | "contractProjectMismatch"
  | "badDate"
  | "badMoney"
  | "badVat"
  | "badNumber"
  | "totalMissing"
  | "revenueTypeMissing"
  | "revenueTypeUnknown"
  | "paymentMethodUnknown"
  | "servicePeriodFormat"
  | "periodLocked"
  | "textTooLong"
  | "badLink";

export interface ImportIssue {
  code: ImportIssueCode;
  /** Cột gây lỗi (hiện trong câu báo). */
  col: Sheet03Column;
  value?: string;
}

export interface ImportDiff {
  col: Sheet03Column;
  /** Đã định dạng để hiện ("" = trống). */
  file: string;
  os: string;
}

export interface ImportPreviewRow {
  line: number;
  invoiceId: string;
  /** OGS-432: chữ gốc cột Revenue Type của file + loại Ogs OS nhận (null = không nhận được / trống). Hiện cạnh nhau ở bản xem trước. */
  revenueTypeRaw: string | null;
  revenueType: RevenueType | null;
  label: ImportLabel;
  diffs: ImportDiff[];
  issues: ImportIssue[];
  /** OGS-412: Cảnh báo (không chặn) — dòng không Lỗi mà có cảnh báo: Mới → WARN; đã có → vẫn Khớp / Lệch, kèm cảnh báo. */
  warnings: ImportWarning[];
  /** OGS-439: lần thu sẽ tạo khi Xác nhận (null = không tạo). */
  collection?: { amount: number; date: string; bankCode: string | null } | null;
  /** OGS-439: hóa đơn đã có sẽ được cập nhật số tiền (gồm VAT) cũ → mới khi Xác nhận. */
  amountUpdate?: { oldGross: number; newGross: number } | null;
}

/** OGS-439: ghi chú (nguồn) của lần thu tạo từ file — phân biệt với lần thu nhập tay; bank-match-sync legForBankMatch dùng để nhận lại lần thu này. */
export const IMPORT_COLLECTION_NOTE = "Nhập Excel sheet 03";

/** OGS-439: lần thu sẽ tạo từ Collected Amount / Collected Date. */
export interface CollectionPlan {
  line: number;
  invoiceCode: string;
  /** null = hóa đơn tạo mới cùng lần nhập (tra id theo mã sau khi tạo). */
  invoiceId: string | null;
  route: "CLIENT_OGS" | "PARTNER_OGS";
  amount: number;
  /** "YYYY-MM-DD". */
  date: string;
  bankTransactionId: string | null;
  bankCode: string | null;
}

/** OGS-439: hóa đơn đã có, cập nhật số tiền theo file (giữ VAT %, chỉ đổi tiền). */
export interface AmountUpdatePlan {
  line: number;
  invoiceId: string;
  code: string;
  oldGross: number;
  newGross: number;
  amountExVat: number;
  /** Ngày hóa đơn (kiểm khóa kỳ lúc ghi). */
  issueDate: string | null;
}

/** OGS-439: hóa đơn đã có trên OS — đủ để quyết định lần thu / cập nhật số tiền. */
export interface ExistingInvoiceInfo {
  id: string;
  vatRate: number;
  issueDate: string | null;
  revenueType: RevenueType;
  /** Tuyến thu của hợp đồng (PARTNER → chặng "Đối tác → OGS"). */
  collectionRoute: string | null;
  /** Số lần thu (mọi chặng) đã có + tổng tiền các chặng về OGS. */
  legCount: number;
  legTotal: number;
  /** Giao dịch NH chiều Vào của các dòng khớp (sheet 06) đã trỏ tới hóa đơn này; free = số tiền giao dịch chưa nối lần thu. */
  matchedBanks: readonly { id: string; code: string; free: number }[];
}

/** OGS-439: giao dịch NH chiều Vào chưa nối lần thu nào — ứng viên nối theo cùng số tiền + cùng ngày. */
export interface FreeBankTxn {
  id: string;
  code: string;
  /** "YYYY-MM-DD". */
  date: string;
  amount: number;
  /** codeKey các chứng từ đã khớp với giao dịch này ở sheet 06 (khớp chứng từ khác → không dùng). */
  matchedDocs: readonly string[];
}

/** Hóa đơn sẽ tạo (dòng Mới / Cảnh báo) — Đã thu = 0, Nguồn dữ liệu = "Nhập Excel". */
export interface NewInvoicePlan {
  line: number;
  code: string;
  /** OGS-412: null = không gắn khách (chỉ dòng Thu nhập tài chính). */
  customerId: string | null;
  contractId: string | null;
  /** OGS-412: Contract_ID gốc của file khi OS chưa có hợp đồng đó (contractId null); còn lại null. */
  sourceContractCode: string | null;
  /** OGS-446: Project_ID gốc của file khi OS chưa có dự án đó (projectId null — khách tìm được); còn lại null. */
  sourceProjectCode: string | null;
  projectId: string | null;
  revenueType: RevenueType;
  installment: string | null;
  invoiceNo: string | null;
  docUrl: string | null;
  issueDate: string | null;
  servicePeriod: string | null;
  revenueRecognitionDate: string | null;
  vatRate: number;
  amountExVat: number;
  dueDate: string | null;
  note: string | null;
  paymentMethod: PaymentMethod | null;
}

export interface Sheet03Lookups {
  /** Hóa đơn đã có trong OS: khoá = codeKey(Invoice_ID) → 27 cột OS đang tính. */
  invoices: ReadonlyMap<string, Sheet03Record>;
  /**
   * Khoá = codeKey(mã). Mảng > 1 phần tử = mã trùng. OGS-439: inClients = khách thuộc space Clients (nơi duy nhất tạo được khách — OGS-383);
   * mã trùng mà đúng 1 khách ở space Clients → chọn khách đó (pickCustomer), còn lại vẫn Lỗi trùng.
   */
  customers: ReadonlyMap<string, readonly { id: string; name: string; inClients?: boolean }[]>;
  contracts: ReadonlyMap<string, { id: string; projectId: string | null; projectCode: string | null; vatRate: number; collectionRoute?: string | null }>;
  projects: ReadonlyMap<string, readonly { id: string; code: string }[]>;
  /** Tháng "YYYY-MM" đã chốt. */
  lockedMonths: ReadonlySet<string>;
  /** Hôm nay (UTC-midnight ngày lịch VN). */
  today: Date;
  /** OGS-439: khoá = codeKey(Invoice_ID) của hóa đơn đã có. Thiếu → không tạo lần thu / không cập nhật số tiền cho hóa đơn đó. */
  existing?: ReadonlyMap<string, ExistingInvoiceInfo>;
  /** OGS-439: giao dịch NH chiều Vào chưa nối lần thu nào. */
  freeBanks?: readonly FreeBankTxn[];
}

/** OGS-439: mã khách → 1 khách: đúng 1 khách; hoặc nhiều khách mà đúng 1 khách ở space Clients (khách thử ở space khác bị bỏ qua). */
export function pickCustomer<T extends { inClients?: boolean }>(hits: readonly T[]): T | null {
  if (hits.length === 1) return hits[0];
  const clients = hits.filter((h) => h.inClients);
  return clients.length === 1 ? clients[0] : null;
}

export interface ImportPlan {
  rows: ImportPreviewRow[];
  creates: NewInvoicePlan[];
  /** OGS-439: lần thu sẽ tạo + hóa đơn đã có sẽ cập nhật số tiền. */
  collections: CollectionPlan[];
  updates: AmountUpdatePlan[];
  /**
   * newWithDiff: dòng sẽ tạo (Mới / Cảnh báo) có số tự tính lệch; existingWithWarning: dòng đã có (Khớp / Lệch) kèm cảnh báo. OGS-439:
   * collections / updates = số lần thu sẽ tạo / số hóa đơn đã có sẽ cập nhật số tiền.
   */
  counts: Record<ImportLabel, number> & { newWithDiff: number; existingWithWarning: number; collections: number; updates: number };
}

export const codeKey = (s: string) => s.trim().toUpperCase();

const LIMITS: Partial<Record<Sheet03Column, number>> = { Đợt: 60, "Ghi chú": 4000, "Service Period (YYYY-MM)": 120 };
const INVOICE_NO_MAX = 60;
const DOC_URL_MAX = 1000;
const CODE_MAX = 20;
/** Độ dài tối đa Contract_ID gốc được giữ (cột fin_invoice.source_contract_code). */
export const SOURCE_CONTRACT_CODE_MAX = 60;

/** Ô trống / 0 coi như nhau với cột tiền + số ngày (file để trống Collected Amount = OS 0). */
function sameValue(col: Sheet03Column, file: Sheet03Value, os: Sheet03Value): boolean {
  const kind = sheet03Kind(col);
  if (kind === "money" || kind === "int") {
    const a = typeof file === "number" ? file : 0;
    const b = typeof os === "number" ? os : 0;
    // Lệch ≤ 1 ₫ do làm tròn → khớp (Giả định G9).
    return kind === "money" ? Math.abs(a - b) <= 1 : a === b;
  }
  if (kind === "vat") return (file ?? null) === (os ?? null) || (typeof file === "number" && typeof os === "number" && Math.abs(file - os) < 0.005);
  if (col === "Service Period (YYYY-MM)" || col === "Period (auto)") {
    const a = file === null ? "" : (normalizeMonth(String(file)) ?? textKey(String(file)));
    const b = os === null ? "" : (normalizeMonth(String(os)) ?? textKey(String(os)));
    return a === b;
  }
  if (col === "Revenue Type") return (file === null ? null : (parseRevenueType(String(file)) ?? textKey(String(file)))) === (os === null ? null : parseRevenueType(String(os)));
  if (col === "Hình thức thu") return (file === null ? null : (parsePaymentMethod(String(file)) ?? textKey(String(file)))) === (os === null ? null : parsePaymentMethod(String(os)));
  return textKey(file === null ? "" : String(file)) === textKey(os === null ? "" : String(os));
}

/** Đọc 1 dòng file → giá trị theo kiểu cột + lỗi định dạng. */
function readRow(cells: Partial<Record<Sheet03Column, string>>): { values: Partial<Sheet03Record>; issues: ImportIssue[] } {
  const values: Partial<Sheet03Record> = {};
  const issues: ImportIssue[] = [];
  for (const col of SHEET03_COLUMNS) {
    if (!(col in cells)) continue;
    const raw = cells[col] ?? "";
    const kind = sheet03Kind(col);
    const p =
      kind === "money" ? parseSheetMoney(raw) : kind === "date" ? parseSheetDate(raw) : kind === "vat" ? parseSheetVat(raw) : kind === "int" ? parseSheetInt(raw) : { ok: true as const, value: raw.trim() || null };
    if (!p.ok) {
      issues.push({ code: kind === "money" ? "badMoney" : kind === "date" ? "badDate" : kind === "vat" ? "badVat" : "badNumber", col, value: raw });
      continue;
    }
    values[col] = p.value;
  }
  return { values, issues };
}

const text = (v: Sheet03Value | undefined): string | null => (v === null || v === undefined || v === "" ? null : String(v));

/** OGS-439: loại Đặt cọc / Thu hộ (TK 3388) — tách riêng, không cộng vào Đã thu (= HELD_REVENUE_TYPES của revenue-tab-model; test so khớp). */
export const HELD_IMPORT_TYPES: ReadonlySet<RevenueType> = new Set<RevenueType>(["DEPOSIT", "COLLECTION_3388"]);

/**
 * OGS-439 — giao dịch NH để nối lần thu (G2, chỉ khi có ĐÚNG 1 ứng viên):
 *  1. dòng khớp (sheet 06) đã có trên OS nối giao dịch tiền vào với hóa đơn này, giao dịch còn đủ tiền chưa nối lần thu;
 *  2. không có → giao dịch tiền vào chưa nối lần thu nào, cùng số tiền + cùng ngày với Collected Date, không khớp chứng từ khác.
 * Nhiều ứng viên / không có → null (vẫn tạo lần thu, cảnh báo chưa nối).
 */
export function bankCandidate(
  invoiceKey: string,
  info: Pick<ExistingInvoiceInfo, "matchedBanks"> | undefined,
  amount: number,
  date: string,
  freeBanks: readonly FreeBankTxn[],
): { id: string; code: string } | null {
  const viaMatch = (info?.matchedBanks ?? []).filter((b) => b.free >= amount);
  if (viaMatch.length > 0) return viaMatch.length === 1 ? { id: viaMatch[0].id, code: viaMatch[0].code } : null;
  const same = freeBanks.filter((b) => b.amount === amount && b.date === date && b.matchedDocs.every((d) => d === invoiceKey));
  return same.length === 1 ? { id: same[0].id, code: same[0].code } : null;
}

const moneyOf = (v: Sheet03Value | undefined): number | null => (typeof v === "number" ? v : null);

/**
 * Đối chiếu các dòng file với OS (spec OGS-249 mục 4, 9):
 *  - Lỗi: thiếu Invoice_ID, Invoice_ID trùng trong file (cả 2 dòng), không tìm thấy Customer_ID / Project_ID, mã trùng nhiều bản ghi, sai
 *    định dạng ngày / tiền / VAT %; dòng Mới còn cần Customer_ID, Revenue Type, Invoice Total, Service Period dạng YYYY-MM, kỳ chưa chốt.
 *  - OGS-412 Cảnh báo (không chặn): Contract_ID chưa có trên OS (dòng Mới → tạo không gắn hợp đồng, giữ mã gốc ở sourceContractCode);
 *    dòng Thu nhập tài chính Customer_ID trống / không tìm thấy → tạo không gắn khách. Dòng Mới có cảnh báo mang nhãn WARN (vẫn tạo).
 *  - OGS-439 Cảnh báo: Due Date sớm hơn Invoice Date (vẫn tạo, giữ 2 ngày như file); các cảnh báo lần thu / số tiền đổi (dưới).
 *  - Invoice_ID đã có: so mọi cột (trừ Account_Code) → Khớp / Lệch. OGS-439: Invoice Total khác → cập nhật số tiền khi kỳ chưa khóa.
 *  - Invoice_ID chưa có: Mới → tạo; cột tự tính + Collected Amount / Date vẫn đối chiếu với số OS sẽ tính (gồm lần thu sẽ tạo), lệch thì báo.
 *  - OGS-439 lần thu (Collected Amount > 0): thiếu Collected Date → cảnh báo, không tạo; hóa đơn đã có lần thu → không tạo thêm (tổng lệch
 *    thì cảnh báo); kỳ của Collected Date đã chốt → cảnh báo, không tạo; còn lại tạo, nối giao dịch NH theo bankCandidate (1 giao dịch chỉ
 *    nối cho 1 dòng của file — 2 dòng cùng nhắm 1 giao dịch → không nối dòng nào).
 */
export function planSheet03Import(fileRows: readonly Sheet03FileRow[], lk: Sheet03Lookups): ImportPlan {
  const idCount = new Map<string, number>();
  for (const r of fileRows) {
    const id = codeKey(r.cells.Invoice_ID ?? "");
    if (id) idCount.set(id, (idCount.get(id) ?? 0) + 1);
  }
  // OGS-439: giao dịch NH ứng viên của từng dòng có Collected Amount + Date; giao dịch bị nhiều dòng nhắm tới → không nối dòng nào.
  const candidates = new Map<number, { id: string; code: string }>();
  const claims = new Map<string, number>();
  for (const r of fileRows) {
    const key = codeKey(r.cells.Invoice_ID ?? "");
    const amount = parseSheetMoney(r.cells["Collected Amount"] ?? "");
    const date = parseSheetDate(r.cells["Collected Date"] ?? "");
    if (!key || !amount.ok || !amount.value || !date.ok || !date.value) continue;
    const cand = bankCandidate(key, lk.existing?.get(key), amount.value, date.value, lk.freeBanks ?? []);
    if (!cand) continue;
    candidates.set(r.line, cand);
    claims.set(cand.id, (claims.get(cand.id) ?? 0) + 1);
  }
  const rows: ImportPreviewRow[] = [];
  const creates: NewInvoicePlan[] = [];
  const collections: CollectionPlan[] = [];
  const updates: AmountUpdatePlan[] = [];
  for (const r of fileRows) {
    const invoiceId = (r.cells.Invoice_ID ?? "").trim();
    const { values: v, issues } = readRow(r.cells);
    const key = codeKey(invoiceId);
    if (!invoiceId) issues.unshift({ code: "missingInvoiceId", col: "Invoice_ID" });
    else if (invoiceId.length > CODE_MAX) issues.unshift({ code: "invoiceIdTooLong", col: "Invoice_ID", value: String(CODE_MAX) });
    if (key && (idCount.get(key) ?? 0) > 1) issues.push({ code: "duplicateInFile", col: "Invoice_ID", value: invoiceId });

    const existing = key ? lk.invoices.get(key) : undefined;
    const warnings: ImportWarning[] = [];
    const revenueRaw = text(v["Revenue Type"]);
    const revenueType = revenueRaw ? parseRevenueType(revenueRaw) : null;
    // OGS-412 (G5): Thu nhập tài chính (so theo chữ / mã Revenue Type, bỏ khoảng trắng thừa, không phân biệt hoa thường) không bắt khách.
    const financial = revenueType === "FINANCIAL_INCOME";

    // Mã tham chiếu.
    const customerCode = text(v.Customer_ID);
    const customerHits = customerCode ? (lk.customers.get(codeKey(customerCode)) ?? []) : [];
    if (customerCode && customerHits.length === 0) {
      if (financial) warnings.push({ code: "customerNotFoundFinancial", col: "Customer_ID", value: customerCode });
      else issues.push({ code: "customerNotFound", col: "Customer_ID", value: customerCode });
    }
    // OGS-439: mã trùng mà đúng 1 khách ở space Clients → chọn khách đó. Còn trùng → Lỗi kể cả Thu nhập tài chính (G3 — TASK-0557 lo).
    const customer = pickCustomer(customerHits);
    if (customerHits.length > 1 && !customer) issues.push({ code: "customerAmbiguous", col: "Customer_ID", value: customerCode ?? "" });
    const contractCode = text(v.Contract_ID);
    const contract = contractCode ? lk.contracts.get(codeKey(contractCode)) : undefined;
    // OGS-412: Contract_ID chưa có trên OS → Cảnh báo (trước là Lỗi). Dòng Mới: tạo không gắn hợp đồng, giữ mã gốc; đã có: chỉ đối chiếu (G4).
    if (contractCode && !contract) warnings.push({ code: existing ? "contractNotFound" : "contractNotLinked", col: "Contract_ID", value: contractCode });
    const projectCode = text(v.Project_ID);
    const projectHits = projectCode ? (lk.projects.get(codeKey(projectCode)) ?? []) : [];
    // OGS-446: Project_ID chưa có trên OS mà Customer_ID tìm được → Cảnh báo (như Contract_ID): dòng Mới tạo không gắn dự án, giữ mã gốc;
    // hóa đơn đã có chỉ đối chiếu. Khách cũng không tìm thấy (hoặc không có khách) → vẫn Lỗi.
    const projectMissing = !!projectCode && projectHits.length === 0;
    if (projectMissing && customer) warnings.push({ code: existing ? "projectNotFoundExisting" : "projectNotLinked", col: "Project_ID", value: projectCode });
    else if (projectMissing) issues.push({ code: "projectNotFound", col: "Project_ID", value: projectCode });
    if (projectHits.length > 1) issues.push({ code: "projectAmbiguous", col: "Project_ID", value: projectCode ?? "" });

    // OGS-446 (G3): hóa đơn đã có mà Loại thu trên OS khác file (vd INV-2026-041 "Đặt cọc" trên OS, file "Dịch vụ") → không ghi đè, chỉ báo.
    const osRevenueType = existing ? parseRevenueType(String(existing["Revenue Type"] ?? "")) : null;
    if (existing && revenueType && osRevenueType && osRevenueType !== revenueType) {
      warnings.push({ code: "revenueTypeKept", col: "Revenue Type", value: `${REVENUE_TYPE_LABEL[osRevenueType]} → ${REVENUE_TYPE_LABEL[revenueType]}` });
    }

    let expected: Sheet03Record | null = existing ?? null;
    let plan: NewInvoicePlan | null = null;
    let project: { id: string; code: string } | null = null;

    if (!existing && invoiceId && issues.length === 0) {
      // Dòng Mới: kiểm thêm các ô bắt buộc để tạo.
      if (!revenueRaw) issues.push({ code: "revenueTypeMissing", col: "Revenue Type" });
      else if (!revenueType) issues.push({ code: "revenueTypeUnknown", col: "Revenue Type", value: revenueRaw });
      const methodRaw = text(v["Hình thức thu"]);
      const method = methodRaw ? parsePaymentMethod(methodRaw) : null;
      if (methodRaw && !method) issues.push({ code: "paymentMethodUnknown", col: "Hình thức thu", value: methodRaw });
      if (!customerCode) {
        if (financial) warnings.push({ code: "customerBlankFinancial", col: "Customer_ID" });
        else issues.push({ code: "customerMissing", col: "Customer_ID" });
      }
      if (contractCode && !contract && contractCode.length > SOURCE_CONTRACT_CODE_MAX) issues.push({ code: "textTooLong", col: "Contract_ID", value: String(SOURCE_CONTRACT_CODE_MAX) });
      const total = moneyOf(v["Invoice Total (gồm VAT)"]);
      if (total === null) issues.push({ code: "totalMissing", col: "Invoice Total (gồm VAT)" });
      const spRaw = text(v["Service Period (YYYY-MM)"]);
      const servicePeriod = spRaw ? normalizeMonth(spRaw) : null;
      if (spRaw && !servicePeriod) issues.push({ code: "servicePeriodFormat", col: "Service Period (YYYY-MM)", value: spRaw });
      project = projectHits[0] ?? null;
      if (project && contract?.projectId && contract.projectId !== project.id) issues.push({ code: "contractProjectMismatch", col: "Project_ID", value: `${contractCode} · ${projectCode}` });
      const issueDate = text(v["Invoice Date"]);
      const dueDate = text(v["Due Date"]);
      // OGS-439: Due Date sớm hơn Invoice Date → Cảnh báo (trước là Lỗi), vẫn tạo, giữ nguyên 2 ngày như file. Form nhập tay vẫn chặn.
      if (issueDate && dueDate && dueDate < issueDate) warnings.push({ code: "dueBeforeIssue", col: "Due Date" });
      if (issueDate && lk.lockedMonths.has(issueDate.slice(0, 7))) issues.push({ code: "periodLocked", col: "Invoice Date", value: issueDate.slice(0, 7) });
      for (const [col, max] of Object.entries(LIMITS) as [Sheet03Column, number][]) {
        const t = text(v[col]);
        if (t && t.length > max) issues.push({ code: "textTooLong", col, value: String(max) });
      }
      const ref = text(v["Số / link hóa đơn"]);
      const isLink = !!ref && /^https?:\/\//i.test(ref);
      if (ref && isLink && (ref.length > DOC_URL_MAX || /\s/.test(ref))) issues.push({ code: "badLink", col: "Số / link hóa đơn", value: ref.slice(0, 80) });
      if (ref && !isLink && ref.length > INVOICE_NO_MAX) issues.push({ code: "textTooLong", col: "Số / link hóa đơn", value: String(INVOICE_NO_MAX) });

      if (issues.length === 0 && revenueType && total !== null && (customer || financial)) {
        const vatRate = typeof v["VAT %"] === "number" ? v["VAT %"] : contract ? contract.vatRate : DEFAULT_VAT_RATE;
        plan = {
          line: r.line,
          code: invoiceId,
          customerId: customer?.id ?? null,
          contractId: contract?.id ?? null,
          sourceContractCode: contract ? null : contractCode,
          sourceProjectCode: projectMissing && !contract?.projectId ? projectCode : null,
          projectId: project?.id ?? contract?.projectId ?? null,
          revenueType,
          installment: text(v.Đợt),
          invoiceNo: ref && !isLink ? ref : null,
          docUrl: ref && isLink ? ref : null,
          issueDate,
          servicePeriod,
          revenueRecognitionDate: text(v["Revenue Recognition Date"]),
          vatRate,
          amountExVat: exVatFromGross(total, vatRate),
          dueDate,
          note: text(v["Ghi chú"]),
          paymentMethod: method,
        };
      }
    }

    // OGS-439: cập nhật số tiền (hóa đơn đã có) + lần thu.
    const info = existing ? lk.existing?.get(key) : undefined;
    let update: AmountUpdatePlan | null = null;
    let collection: CollectionPlan | null = null;
    if (issues.length === 0 && (plan || info)) {
      let gross = plan ? withVat(plan.amountExVat, plan.vatRate) : moneyOf(existing?.["Invoice Total (gồm VAT)"]) ?? 0;
      if (info) {
        const fileTotal = moneyOf(v["Invoice Total (gồm VAT)"]);
        if (fileTotal !== null && Math.abs(fileTotal - gross) > 1) {
          const month = info.issueDate ? info.issueDate.slice(0, 7) : null;
          if (month && lk.lockedMonths.has(month)) {
            warnings.push({ code: "amountChangedLocked", col: "Invoice Total (gồm VAT)", value: month, amounts: [gross, fileTotal] });
          } else {
            const amountExVat = exVatFromGross(fileTotal, info.vatRate);
            const newGross = withVat(amountExVat, info.vatRate);
            warnings.push({ code: "amountChanged", col: "Invoice Total (gồm VAT)", amounts: [gross, newGross] });
            update = { line: r.line, invoiceId: info.id, code: invoiceId, oldGross: gross, newGross, amountExVat, issueDate: info.issueDate };
            gross = newGross;
          }
        }
      }
      const amount = moneyOf(v["Collected Amount"]);
      if (amount !== null && amount > 0) {
        const date = text(v["Collected Date"]);
        if (!date) warnings.push({ code: "collectedNoDate", col: "Collected Date" });
        else if (info && info.legCount > 0) {
          // G3: hóa đơn đã có lần thu (nhập tay / lần nhập trước) → không tạo thêm; tổng lệch file → cảnh báo.
          if (Math.abs(info.legTotal - amount) > 1) warnings.push({ code: "collectionTotalDiff", col: "Collected Amount", amounts: [info.legTotal, amount] });
        } else if (lk.lockedMonths.has(date.slice(0, 7))) warnings.push({ code: "collectionPeriodLocked", col: "Collected Date", value: date.slice(0, 7) });
        else {
          const cand = candidates.get(r.line);
          const bank = cand && claims.get(cand.id) === 1 ? cand : null;
          const route = (plan ? contract?.collectionRoute : info?.collectionRoute) === "PARTNER" ? "PARTNER_OGS" : "CLIENT_OGS";
          collection = { line: r.line, invoiceCode: invoiceId, invoiceId: info?.id ?? null, route, amount, date, bankTransactionId: bank?.id ?? null, bankCode: bank?.code ?? null };
          if (!bank) warnings.push({ code: "collectionNotLinked", col: "Collected Amount" });
          // G4 (TASK-0481): cọc / thu hộ — lần thu vào "Cọc / thu hộ đã thu", không cộng vào Đã thu.
          if (HELD_IMPORT_TYPES.has(plan ? plan.revenueType : info!.revenueType)) warnings.push({ code: "collectionHeld", col: "Revenue Type" });
          if (amount > gross) warnings.push({ code: "collectionOverGross", col: "Collected Amount", amounts: [gross, amount] });
        }
      }
    }

    if (plan) {
      // Số OS sẽ tính sau khi tạo (kể cả lần thu sẽ tạo — chỉ tính Đã thu khi đã nối giao dịch NH, luật D9).
      const gross = withVat(plan.amountExVat, plan.vatRate);
      const received = collection?.bankTransactionId ? collection.amount : 0;
      expected = sheet03Record({
        code: invoiceId,
        contractCode: contractCode,
        customerCode: customer ? customerCode : null,
        customerOnlyName: customer?.name ?? null,
        projectCode: project?.code ?? contract?.projectCode ?? null,
        sourceProjectCode: plan.sourceProjectCode,
        revenueType: plan.revenueType,
        installment: plan.installment,
        invoiceNo: plan.invoiceNo,
        docUrl: plan.docUrl,
        issueDate: plan.issueDate,
        servicePeriod: plan.servicePeriod,
        revenueRecognitionDate: plan.revenueRecognitionDate,
        vatRate: plan.vatRate,
        gross,
        dueDate: plan.dueDate,
        received,
        collectedDate: received > 0 ? collection!.date : null,
        daysOverdue: daysOverdueOf(plan.dueDate ? parseDateOnly(plan.dueDate) : null, lk.today, gross - received),
        bankMatched: received > 0,
        note: plan.note,
        dataSource: DATA_SOURCE_EXCEL,
        paymentMethod: plan.paymentMethod,
      });
    }

    const diffs: ImportDiff[] = [];
    if (issues.length === 0 && expected) {
      for (const col of SHEET03_COLUMNS) {
        if (col === "Invoice_ID" || SHEET03_NOT_COMPARED.has(col) || !(col in r.cells)) continue;
        // Dòng Mới: chỉ đối chiếu cột tự tính + Collected (cột nhập tay lấy đúng từ file).
        if (!existing && !SHEET03_COMPUTED.has(col)) continue;
        const fileValue = v[col] ?? null;
        if (!sameValue(col, fileValue, expected[col])) diffs.push({ col, file: formatSheet03(col, fileValue), os: formatSheet03(col, expected[col]) });
      }
    }
    const label: ImportLabel = issues.length > 0 ? "ERROR" : existing ? (diffs.length > 0 ? "DIFF" : "MATCH") : warnings.length > 0 ? "WARN" : "NEW";
    if (isCreateLabel(label) && plan) creates.push(plan);
    const ok = label !== "ERROR" && (!!existing || (isCreateLabel(label) && !!plan));
    if (ok && collection) collections.push(collection);
    if (ok && update) updates.push(update);
    rows.push({
      line: r.line,
      invoiceId,
      revenueTypeRaw: revenueRaw,
      revenueType,
      label,
      diffs,
      issues,
      warnings,
      collection: ok && collection ? { amount: collection.amount, date: collection.date, bankCode: collection.bankCode } : null,
      amountUpdate: ok && update ? { oldGross: update.oldGross, newGross: update.newGross } : null,
    });
  }
  const counts = { NEW: 0, WARN: 0, MATCH: 0, DIFF: 0, ERROR: 0, newWithDiff: 0, existingWithWarning: 0, collections: collections.length, updates: updates.length };
  for (const row of rows) {
    counts[row.label]++;
    if (isCreateLabel(row.label) && row.diffs.length > 0) counts.newWithDiff++;
    if ((row.label === "MATCH" || row.label === "DIFF") && row.warnings.length > 0) counts.existingWithWarning++;
  }
  return { rows, creates, collections, updates, counts };
}

/** OGS-439: chữ ký kế hoạch ghi — xem trước và Xác nhận phải ra cùng chữ ký (khác → "changed", xem trước lại). */
export function importSignature(plan: Pick<ImportPlan, "creates" | "collections" | "updates">): string {
  return JSON.stringify({
    c: plan.creates.map((c) => c.code),
    l: plan.collections.map((c) => [c.invoiceCode, c.amount, c.date, c.bankCode]),
    u: plan.updates.map((u) => [u.code, u.oldGross, u.newGross]),
  });
}

/** Số thứ tự của mã INV-YYYY-NNN (để đẩy bộ đếm INV lên, tránh Nhập Thu sau này cấp trùng mã đã nhập). Không đúng mẫu → null. */
export function invoiceSeqOf(code: string): number | null {
  const m = /^INV-\d{4}-(\d{1,9})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}
