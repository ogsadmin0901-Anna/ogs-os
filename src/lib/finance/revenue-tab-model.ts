// OGS-402 — Tab "Doanh thu & Hóa đơn" của /finance theo FIN Studio V4. THUẦN (không DB, không giờ hệ thống), dùng chung trang, file xuất
// và test (revenue-tab-model.test.ts).
//  - Bảng Hóa đơn ĐÚNG 12 cột, đúng thứ tự (REVENUE_TABLE_COLUMNS); 27 cột FO sheet 03 còn nguyên trong drawer + file Xuất Excel / CSV.
//  - Kỳ (G1): theo Revenue Recognition Date, hóa đơn chưa có ngày đó → theo ngày hóa đơn (recognitionDateOf; điều kiện DB ở
//    finance-scope.ts recognitionDateWhere). Hóa đơn chưa có cả 2 ngày vẫn hiện để mở / sửa được (như trước).
//  - Trạng thái (G3): đúng Payment Status (auto) của sheet 03 — cột Status hiện gì thì ô lọc lọc đúng cái đó (sheet03StatusOf, không đổi luật).
//    Thêm lọc phụ Khớp NH / Chưa khớp theo "Bank match (auto)".
//  - 4 thẻ KPI tính trên ĐÚNG các dòng của bảng (cùng bộ lọc). Đặt cọc / Thu hộ (cách A — OGS-378) chỉ vào thẻ Cọc / thu hộ.

import { countsAsRevenue, type RevenueType } from "@/lib/finance/finance-catalog";
import { INVOICE_STATUS_VALUES, type InvoiceStatusCode } from "@/lib/finance/finance-filter-model";
import { SHEET03_STATUS, sheet03StatusOf, type Sheet03Status } from "@/lib/finance/invoice-sheet03-model";
import { safeText, type ExportSheet, type ExportValue } from "@/lib/finance/finance-export-model";
import { revenueDateOf } from "@/lib/finance/revenue-recognition";

/** 12 cột của bảng Hóa đơn — ĐÚNG thứ tự spec V4, Mã INV cuối. Chữ hiển thị: messages components.finance.revenueV4.col.<key>. */
export const REVENUE_TABLE_COLUMNS = [
  "client",
  "project",
  "installment",
  "revenueType",
  "exVat",
  "vat",
  "gross",
  "received",
  "outstanding",
  "due",
  "status",
  "code",
] as const;
export type RevenueTableColumn = (typeof REVENUE_TABLE_COLUMNS)[number];

/** Cột số tiền (căn phải, đủ chữ số VND). */
export const REVENUE_MONEY_COLUMNS: ReadonlySet<RevenueTableColumn> = new Set<RevenueTableColumn>(["exVat", "vat", "gross", "received", "outstanding"]);

// ---------- Loại thu ----------

/** Đặt cọc / Thu hộ (TK 3388): có trong dòng tiền nhưng không phải doanh thu — tách riêng (cách A, OGS-378). */
export const HELD_REVENUE_TYPES: readonly RevenueType[] = ["DEPOSIT", "COLLECTION_3388"];

export function isHeldMoney(type: string): boolean {
  return (HELD_REVENUE_TYPES as readonly string[]).includes(type);
}

// ---------- Kỳ ----------

/** Ngày dùng để lọc kỳ: ngày ghi nhận doanh thu, chưa có thì ngày hóa đơn; cả 2 trống → null. OGS-401: MỘT luật D1 (revenue-recognition.ts). */
export function recognitionDateOf(r: { revenueRecognitionDate: string | null; issueDate: string | null }): string | null {
  return revenueDateOf(r);
}

// ---------- Trạng thái ----------

const STATUS_CODE: Record<Sheet03Status, InvoiceStatusCode> = {
  [SHEET03_STATUS.PAID]: "PAID",
  [SHEET03_STATUS.PARTIAL]: "PARTIAL",
  [SHEET03_STATUS.OVERDUE]: "OVERDUE",
  [SHEET03_STATUS.UNPAID]: "UNPAID",
};

/** Thứ tự lựa chọn của ô Trạng thái tab này: Chưa thu · Thu một phần · Đã thu đủ · Quá hạn. */
export const REVENUE_STATUS_VALUES: readonly InvoiceStatusCode[] = ["UNPAID", "PARTIAL", "PAID", "OVERDUE"];

/** Mã trạng thái của 1 hóa đơn — đúng Payment Status (auto) của sheet 03 (cột Status của bảng). */
export function revenueStatusCode(r: { outstanding: number; received: number; daysOverdue: number }): InvoiceStatusCode {
  return STATUS_CODE[sheet03StatusOf({ outstanding: r.outstanding, collected: r.received, daysOverdue: r.daysOverdue })];
}

/** Mã lọc trạng thái hợp lệ? (cùng bộ mã với ô Status chung của tab — finance-filter-model.ts). */
export function isRevenueStatusCode(v: unknown): v is InvoiceStatusCode {
  return typeof v === "string" && (INVOICE_STATUS_VALUES as readonly string[]).includes(v);
}

export function revenueStatusMatches(code: string | null, r: { outstanding: number; received: number; daysOverdue: number }): boolean {
  if (!code || !isRevenueStatusCode(code)) return true;
  return revenueStatusCode(r) === code;
}

// ---------- Khớp NH ----------

/** Lọc phụ Khớp NH (?match=): MATCHED = mọi lần thu về OGS đã nối giao dịch NH; UNMATCHED = còn lại. */
export const BANK_MATCH_VALUES = ["MATCHED", "UNMATCHED"] as const;
export type BankMatchCode = (typeof BANK_MATCH_VALUES)[number];

export function parseBankMatch(v: unknown): BankMatchCode | null {
  return typeof v === "string" && (BANK_MATCH_VALUES as readonly string[]).includes(v) ? (v as BankMatchCode) : null;
}

export function bankMatchMatches(code: BankMatchCode | null, bankMatched: boolean): boolean {
  if (!code) return true;
  return code === "MATCHED" ? bankMatched : !bankMatched;
}

// ---------- Tìm kiếm ----------

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase();

/** Tìm theo tên khách, nội dung / đợt, mã (INV, CON, CUS, PRJ), số hóa đơn, ghi chú — không phân biệt dấu, hoa / thường. */
export function revenueSearchMatches(
  q: string,
  r: {
    code: string;
    contractCode: string | null;
    contractTitle: string | null;
    customerName: string | null;
    customerCode: string | null;
    projectCode: string | null;
    projectName: string | null;
    installment: string | null;
    servicePeriod: string | null;
    invoiceNo: string | null;
    note: string | null;
  },
): boolean {
  const needle = fold(q.trim());
  if (!needle) return true;
  return [r.code, r.contractCode, r.contractTitle, r.customerName, r.customerCode, r.projectCode, r.projectName, r.installment, r.servicePeriod, r.invoiceNo, r.note].some(
    (v) => !!v && fold(v).includes(needle),
  );
}

// ---------- KPI ----------

export interface RevenueKpiRow {
  revenueType: string;
  amountExVat: number;
  received: number;
  outstanding: number;
  revenueRecognitionDate: string | null;
  issueDate: string | null;
}

export interface RevenueKpis {
  /** Doanh thu ghi nhận: Σ trước VAT, chỉ loại Dịch vụ, có ngày ghi nhận (hoặc ngày hóa đơn) trong kỳ. */
  recognized: number;
  /** Đã thu (về OGS, đã nối NH) — không gồm Đặt cọc / Thu hộ. */
  collected: number;
  /** Còn phải thu gồm VAT (D2) — chỉ phần còn nợ > 0, không gồm Đặt cọc / Thu hộ. */
  outstanding: number;
  /** Cọc / thu hộ đã thu — tách riêng, không vào P&L. */
  held: { total: number; deposit: number; collection: number; outstanding: number };
}

/** 4 thẻ KPI trên đúng các dòng đang hiện ở bảng (cùng bộ lọc). `from`–`to` = kỳ đang lọc ("YYYY-MM-DD", gồm 2 đầu). */
export function revenueKpis(rows: readonly RevenueKpiRow[], range: { from: string; to: string }): RevenueKpis {
  const out: RevenueKpis = { recognized: 0, collected: 0, outstanding: 0, held: { total: 0, deposit: 0, collection: 0, outstanding: 0 } };
  for (const r of rows) {
    if (isHeldMoney(r.revenueType)) {
      out.held.total += r.received;
      if (r.revenueType === "DEPOSIT") out.held.deposit += r.received;
      else out.held.collection += r.received;
      out.held.outstanding += Math.max(0, r.outstanding);
      continue;
    }
    out.collected += r.received;
    out.outstanding += Math.max(0, r.outstanding);
    const d = recognitionDateOf(r);
    if (countsAsRevenue(r.revenueType) && d && d >= range.from && d <= range.to) out.recognized += r.amountExVat;
  }
  return out;
}

// ---------- CSV ----------

/** "2026-12-24" → "24/12/2026"; chữ khác giữ nguyên. */
const dmy = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : v);

function csvCell(v: ExportValue, kind: string | undefined): string {
  if (v === null || v === undefined) return "";
  let s: string;
  if (typeof v === "number") s = kind === "ratio" ? `${(v * 100).toFixed(1)}%` : String(v);
  else s = safeText(kind === "date" ? dmy(v) : v);
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * 1 sheet → nội dung file CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt, ngăn cách dấu phẩy, xuống dòng CRLF). Cùng cột + dòng với
 * file Excel (số tiền ghi số nguyên không định dạng, ngày dd/mm/yyyy, VAT % dạng 8.0%). Chữ bắt đầu bằng = + - @ → thêm ' (chặn công thức).
 */
export function sheetToCsv(sheet: ExportSheet): string {
  const lines = [sheet.columns.map((c) => csvCell(c.header, "text")).join(",")];
  for (const row of sheet.rows) lines.push(sheet.columns.map((c, i) => csvCell(row[i] ?? null, c.kind)).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Tên file CSV: như tên file Excel, đuôi .csv. */
export function csvFileName(xlsxName: string): string {
  return xlsxName.replace(/\.xlsx$/i, "") + ".csv";
}

// ---------- Sub-tab Hợp đồng / Phụ lục (đọc thẳng record Client Studio — không tạo bản ghi) ----------

/** 1 dòng sub-tab Hợp đồng: chỉ hợp đồng chính (fin_contract.kind = CONTRACT). Client / Nhãn suy qua dự án (như finance-scope.ts). */
export interface ContractListRow {
  id: string;
  code: string;
  title: string;
  clientName: string | null;
  brandName: string | null;
  /** Chữ Contract Status lưu DB. */
  status: string;
  /** Ngày ký; chưa ký → ngày bắt đầu; chưa có → ngày tạo ("YYYY-MM-DD"). */
  date: string;
  projectCode: string | null;
}

/** Phụ lục cũ lưu chung bảng hợp đồng (fin_contract.kind = ANNEX) — hiện ở sub-tab Phụ lục (G2), mã hợp đồng cha nếu DB đã có liên kết. */
export interface LegacyAnnexRow {
  id: string;
  code: string;
  title: string;
  clientName: string | null;
  brandName: string | null;
  status: string;
  parentId: string | null;
  parentCode: string | null;
}

/** Ngày của dòng Hợp đồng: ngày ký → ngày bắt đầu → ngày tạo. */
export function contractListDate(c: { signedDate: string | null; startDate: string | null; createdAt: string }): string {
  return c.signedDate ?? c.startDate ?? c.createdAt.slice(0, 10);
}

// ---------- Drawer chi tiết hóa đơn ----------

/** 1 đợt thu (chặng) của hóa đơn trong drawer. */
export interface DrawerLeg {
  id: string;
  route: string;
  amount: number;
  /** "YYYY-MM-DD" — ngày thu thực tế của đợt. */
  date: string;
  /** Được tính "Đã thu" (đích OGS + nối NH chiều Vào). */
  counted: boolean;
  unverified: boolean;
  bankId: string | null;
  bankCode: string | null;
  docUrl: string | null;
  note: string | null;
}

/** 1 dòng phân bổ của 1 giao dịch NH: chứng từ nào nhận bao nhiêu (dòng khớp sheet 06; giao dịch chưa có dòng khớp → theo các chặng nối). */
export interface AllocationLine {
  /** Mã dòng khớp MAT-…; null khi lấy theo chặng. */
  code: string | null;
  docType: string;
  docCode: string;
  amount: number;
  /** Dòng của chính hóa đơn đang xem. */
  current: boolean;
}

export interface DrawerAllocation {
  bankId: string;
  bankCode: string;
  bankDate: string;
  bankAmount: number;
  counterparty: string | null;
  lines: AllocationLine[];
  /** Σ các dòng phân bổ của giao dịch. */
  allocated: number;
}

export type DrawerHistoryKind = "created" | "updated" | "leg" | "match";

/** Lịch sử (G4): chỉ những gì DB đã có — tạo / sửa gần nhất của hóa đơn, các lần ghi đợt thu, các dòng khớp NH. Không có bảng nhật ký sửa. */
export interface DrawerHistoryItem {
  /** ISO. */
  at: string;
  kind: DrawerHistoryKind;
  actor: string | null;
  /** Số tiền (đợt thu / dòng khớp). */
  amount: number | null;
  /** Mã liên quan (BNK / MAT) hoặc nguồn dữ liệu của hóa đơn. */
  ref: string | null;
}

export interface InvoiceDrawerData<TInvoice = unknown> {
  invoice: TInvoice;
  legs: DrawerLeg[];
  allocations: DrawerAllocation[];
  history: DrawerHistoryItem[];
}

export interface MatchSourceLine {
  code: string;
  docType: string;
  docCode: string;
  amount: number;
  invoiceId: string | null;
}

export interface LegSourceLine {
  invoiceId: string;
  invoiceCode: string;
  amount: number;
}

/**
 * Các dòng phân bổ của 1 giao dịch NH: có dòng khớp (sheet 06) → theo dòng khớp; chưa có → theo các chặng thu đang nối giao dịch đó.
 * Đánh dấu dòng của hóa đơn đang xem. Một giao dịch trả nhiều hóa đơn → liệt kê đủ (spec mục 9).
 */
export function allocationLines(invoiceId: string, matches: readonly MatchSourceLine[], legs: readonly LegSourceLine[]): AllocationLine[] {
  if (matches.length > 0) {
    return matches.map((m) => ({ code: m.code, docType: m.docType, docCode: m.docCode, amount: m.amount, current: m.invoiceId === invoiceId }));
  }
  return legs.map((l) => ({ code: null, docType: "INV", docCode: l.invoiceCode, amount: l.amount, current: l.invoiceId === invoiceId }));
}

/** Lịch sử mới nhất trước; "sửa gần nhất" chỉ khi khác lúc tạo (> 1 phút). */
export function buildDrawerHistory(input: {
  createdAt: string;
  createdBy: string | null;
  dataSource: string | null;
  updatedAt: string;
  legs: readonly { createdAt: string; createdBy: string | null; amount: number; bankCode: string | null }[];
  matches: readonly { createdAt: string; createdBy: string | null; amount: number; code: string }[];
}): DrawerHistoryItem[] {
  const items: DrawerHistoryItem[] = [{ at: input.createdAt, kind: "created", actor: input.createdBy, amount: null, ref: input.dataSource }];
  if (Date.parse(input.updatedAt) - Date.parse(input.createdAt) > 60_000) items.push({ at: input.updatedAt, kind: "updated", actor: null, amount: null, ref: null });
  for (const l of input.legs) items.push({ at: l.createdAt, kind: "leg", actor: l.createdBy, amount: l.amount, ref: l.bankCode });
  for (const m of input.matches) items.push({ at: m.createdAt, kind: "match", actor: m.createdBy, amount: m.amount, ref: m.code });
  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
