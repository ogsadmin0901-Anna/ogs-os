// Bộ lọc chung của /finance V6.3 (OGS-201, màn W09): Client · Brand · Status · From–To — nằm trên thanh tab, lưu trên URL
// (?client=&brand=&status=&from=&to=). THUẦN (không DB, không giờ hệ thống — "bây giờ" do người gọi truyền), dùng chung server + client.
// Test: finance-filter-model.test.ts.
//
//  - Client / Brand: id hoặc "none" (= "Không gắn": không suy ra được Client / Brand từ Dự án). Suy ra qua Dự án — finance-scope.ts.
//  - Status: lựa chọn đổi theo tab / mục con đang mở (statusKindOf); tab không có trạng thái → ẩn ô, giá trị bị bỏ.
//  - From–To: "YYYY-MM-DD", mặc định tháng hiện tại (giờ VN); đảo ngược thì tự đổi chỗ.
//  - Ô nào không áp cho tab đang mở thì ẩn (filterFieldsOf) — không lọc ngầm.

import { CONTRACT_STATUS_CODE, CONTRACT_STATUSES, type FinanceLocation } from "@/lib/finance/finance-catalog";
import { LINE_STATUSES, PAYMENT_STATUS } from "@/lib/finance/finance-formulas";
import { ANNEX_STATUSES } from "@/lib/annexes/annex-model";
import { vnParts } from "@/lib/vn-time";
import { COMPANY_START_DATE, COMPANY_START_MONTH, clampStartDate } from "@/lib/company-start";
import { BANK_RECON_STATUSES } from "@/lib/finance/bank-tab-model";
import { EXPENSE_STATUS_VALUES } from "@/lib/finance/expense-tab-model";
import { ARAP_ALERTS } from "@/lib/finance/arap-tab-model";

/** Giá trị "Không gắn" của Client / Brand. */
export const FIN_NONE = "none";

export interface FinanceFilters {
  /** Id khách (CrmCustomer) | "none" | null (tất cả). */
  client: string | null;
  /** Id nhãn (CustomerBrand) | "none" | null (tất cả). */
  brand: string | null;
  /** Mã trạng thái theo tab đang mở (statusValues) | null. */
  status: string | null;
  /** "YYYY-MM-DD", gồm cả 2 đầu. */
  from: string;
  to: string;
}

// ---------- Trạng thái theo tab ----------

/**
 * "line" = Line Status của Bank Reconciliation (OGS-202 — API v1). "bank" = 4 trạng thái đối soát của tab Ngân hàng & Đối soát (OGS-404).
 * "arap" = 4 cảnh báo của Tab 6 Phải thu & Phải trả (OGS-405 — Quá hạn · Sắp đến hạn · Thu / Trả một phần · Không có hạn).
 */
export type FinStatusKind = "task" | "invoice" | "contract" | "expense" | "annex" | "line" | "bank" | "arap";

/** Trạng thái việc (WorkItemStatus) theo thứ tự luồng. Chữ: messages common.workStatusHrFin. */
export const TASK_STATUS_VALUES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"] as const;

/** Payment Status của hóa đơn → mã trên URL (cột tính sẵn lưu chữ tiếng Việt — PAYMENT_STATUS). */
export const INVOICE_STATUS_VALUES = ["PAID", "OVERDUE", "PARTIAL", "UNPAID"] as const;
export type InvoiceStatusCode = (typeof INVOICE_STATUS_VALUES)[number];
export const INVOICE_STATUS_TEXT: Record<InvoiceStatusCode, string> = {
  PAID: PAYMENT_STATUS.PAID,
  OVERDUE: PAYMENT_STATUS.OVERDUE,
  PARTIAL: PAYMENT_STATUS.PARTIAL,
  UNPAID: PAYMENT_STATUS.UNPAID,
};

/**
 * OGS-403: Khoản chi — Status tự tính (expense-tab-model.ts): Chờ duyệt · Từ chối · Đã thanh toán · Quá hạn · Thanh toán một phần · Chưa
 * thanh toán (đúng danh sách mục 5 spec, thay 2 mã cũ Đã trả / Chưa trả).
 */
export { EXPENSE_STATUS_VALUES, type ExpenseStatusCode } from "@/lib/finance/expense-tab-model";

/** Mã Contract Status (CONTRACT_STATUS_CODE) theo đúng thứ tự danh mục. */
export const CONTRACT_STATUS_VALUES: readonly string[] = CONTRACT_STATUSES.map((s) => CONTRACT_STATUS_CODE[s]);

/** Mã Contract Status → chữ lưu DB. Mã lạ → null. */
export function contractStatusOfCode(code: string): string | null {
  return CONTRACT_STATUSES.find((s) => CONTRACT_STATUS_CODE[s] === code) ?? null;
}

export function statusValues(kind: FinStatusKind): readonly string[] {
  switch (kind) {
    case "task":
      return TASK_STATUS_VALUES;
    case "invoice":
      return INVOICE_STATUS_VALUES;
    case "contract":
      return CONTRACT_STATUS_VALUES;
    case "expense":
      return EXPENSE_STATUS_VALUES;
    case "annex":
      return ANNEX_STATUSES;
    case "line":
      return LINE_STATUSES;
    case "bank":
      return BANK_RECON_STATUSES;
    case "arap":
      return ARAP_ALERTS;
  }
}

// ---------- Ô nào hiện ở tab nào ----------

export interface FilterFields {
  /** Client + Brand. */
  scope: boolean;
  /** Loại trạng thái của ô Status; null = ẩn ô Status. */
  status: FinStatusKind | null;
  /** From–To. */
  dates: boolean;
  /** OGS-401: From–To chọn bằng ô chọn tháng (Kỳ báo cáo) — ghi xuống From–To = đầu / cuối tháng để link sang tab khác giữ đúng kỳ. */
  month?: boolean;
}

const NONE_FIELDS: FilterFields = { scope: false, status: null, dates: false };

/**
 * Ô lọc của tab / mục con:
 *  - Tổng quan (OGS-401): Client, Brand, Kỳ báo cáo = ô chọn tháng (ghi From–To; thẻ Số dư NH / Thu – Chi không theo Client / Brand).
 *  - Tasks: cả 4 (From–To theo hạn).
 *  - Revenue & Invoice: Hóa đơn — cả 4 (theo ngày hóa đơn); Hợp đồng / Phụ lục — Client, Brand, Status (không có ngày chung).
 *  - Expense & Payment: Khoản chi — cả 4 (theo ngày chi); Nhà cung cấp, Sub-category — không ô nào (danh mục — OGS-403).
 *  - Ngân hàng & Đối soát (OGS-404, gộp Bank Transactions + Bank Reconciliation): Status = 4 trạng thái đối soát; Kỳ (1 tháng, lưu bằng
 *    From–To đầu / cuối tháng) + Tài khoản là ô riêng của tab (finance-frame.tsx bankFilters) — không dùng From–To tự do.
 *  - Phải thu & Phải trả (OGS-405, 2 sub-tab AR | AP): Client, Brand, Trạng thái = 4 cảnh báo; Ngày báo cáo (?asof=) + NCC (?vendor=, chỉ
 *    AP) là ô riêng của tab (finance-frame.tsx arapFilters) — không có From–To.
 *  - P&L: Client, Brand (kỳ tháng / quý / năm chọn trong tab); Khóa kỳ — không ô nào.
 *  - Tab "Đang xây dựng": không ô nào.
 */
export function filterFieldsOf(loc: FinanceLocation): FilterFields {
  switch (loc.tab) {
    case "dashboard":
      return { scope: true, status: null, dates: true, month: true };
    case "tasks":
      return { scope: true, status: "task", dates: true };
    case "revenue":
      if (loc.sub === "contracts") return { scope: true, status: "contract", dates: false };
      if (loc.sub === "annexes") return { scope: true, status: "annex", dates: false };
      return { scope: true, status: "invoice", dates: true };
    case "expense":
      return loc.sub === "vendors" || loc.sub === "subcategories" ? NONE_FIELDS : { scope: true, status: "expense", dates: true };
    case "bank":
      // OGS-449: sub-tab Tiền gửi & CCTG không có trạng thái đối soát (chỉ Kỳ + Tài khoản của tab).
      return loc.sub === "deposits" ? { scope: false, status: null, dates: false } : { scope: false, status: "bank", dates: false };
    case "arap":
      return { scope: true, status: "arap", dates: false };
    case "pnl":
      return loc.sub === "locks" ? NONE_FIELDS : { scope: true, status: null, dates: false };
    default:
      return NONE_FIELDS;
  }
}

/**
 * OGS-396 (FIN Studio V4): ô lọc của THANH LỌC CHUNG trên khung trang. Tab Công việc có bộ lọc riêng (kỳ ngày / tuần / tháng, Brand, Trạng
 * thái, Ưu tiên, PIC) → ẩn thanh lọc chung để không có 2 bộ lọc chồng nhau. filterFieldsOf giữ nguyên (đọc bộ lọc trên URL, file Xuất Excel).
 */
export function frameFieldsOf(loc: FinanceLocation): FilterFields {
  return loc.tab === "tasks" ? NONE_FIELDS : filterFieldsOf(loc);
}

export function hasAnyField(f: FilterFields): boolean {
  return f.scope || f.status !== null || f.dates;
}

// ---------- Ngày ----------

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" có thật (2000–2100)? */
export function isYmd(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = YMD_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Ngày đầu / cuối tháng hiện tại (giờ VN). */
export function currentMonthRange(now: Date): { from: string; to: string } {
  const p = vnParts(now);
  const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  const ym = `${p.year}-${pad2(p.month)}`;
  return { from: `${ym}-01`, to: `${ym}-${pad2(last)}` };
}

/** "2026-12-21" → "2026-12". */
export function monthOfYmd(ymd: string): string {
  return ymd.slice(0, 7);
}

/** Ngày đầu / cuối của tháng "YYYY-MM". */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad2(last)}` };
}

/** `count` tháng liền nhau kết thúc ở `month` (tăng dần): ("2027-01", 3) → ["2026-11", "2026-12", "2027-01"]. */
export function monthsEndingAt(month: string, count: number): string[] {
  const [y, m] = month.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const idx = y * 12 + (m - 1) - i;
    out.push(`${Math.floor(idx / 12)}-${pad2((idx % 12) + 1)}`);
  }
  return out;
}

// ---------- Đọc / ghi URL ----------

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Id / "none" hợp lệ; lạ → null (không lọc). */
export function pickScopeValue(value: unknown): string | null {
  return typeof value === "string" && ID_RE.test(value) ? value : null;
}

/** Query string → bộ lọc của chỗ đang mở. Giá trị lạ bị bỏ; Status không thuộc tab → bỏ; From–To thiếu / sai → tháng hiện tại; trước 2026 → kéo về 2026. */
export function parseFinanceFilters(params: Record<string, unknown>, loc: FinanceLocation, now: Date): FinanceFilters {
  const fields = filterFieldsOf(loc);
  const month = currentMonthRange(now);
  let from = isYmd(params.from) ? params.from : month.from;
  let to = isYmd(params.to) ? params.to : month.to;
  if (from > to) [from, to] = [to, from];
  // OGS-286: không lọc trước 01/01/2026 — khoảng nằm trọn trước mốc → tháng đầu tiên hợp lệ (01/2026); chỉ đầu Từ trước mốc → kéo lên mốc.
  if (to < COMPANY_START_DATE) ({ from, to } = monthBounds(COMPANY_START_MONTH));
  else from = clampStartDate(from);
  const status = typeof params.status === "string" && fields.status && statusValues(fields.status).includes(params.status) ? params.status : null;
  return { client: pickScopeValue(params.client), brand: pickScopeValue(params.brand), status, from, to };
}

/**
 * Link tới 1 chỗ của /finance giữ bộ lọc chung (Client, Brand, From–To). Status KHÔNG mang theo (mỗi tab một bộ trạng thái).
 * From–To mặc định (tháng hiện tại) thì bỏ khỏi URL cho gọn.
 */
export function financeHref(loc: FinanceLocation, f: Pick<FinanceFilters, "client" | "brand" | "from" | "to">, defaults: { from: string; to: string }): string {
  const q = new URLSearchParams();
  q.set("tab", loc.tab);
  if (loc.sub) q.set("sub", loc.sub);
  if (f.client) q.set("client", f.client);
  if (f.brand) q.set("brand", f.brand);
  if (f.from !== defaults.from || f.to !== defaults.to) {
    q.set("from", f.from);
    q.set("to", f.to);
  }
  return `/finance?${q.toString()}`;
}

/** Đổi 1 ô của bộ lọc trên query hiện có (giữ tham số riêng của tab như period / project / cc). Giá trị trống → xoá khỏi URL. */
export function withFilterParam(current: string, changes: Record<string, string | null>): string {
  const q = new URLSearchParams(current);
  for (const [k, v] of Object.entries(changes)) {
    if (v) q.set(k, v);
    else q.delete(k);
  }
  // Link cũ ?tab=contracts… đã mở đúng chỗ — giữ nguyên tab, bỏ tham số mở form một lần (edit / task).
  q.delete("edit");
  q.delete("task");
  q.delete("new");
  return q.toString();
}

/** Đang lọc Client / Brand (thẻ Số dư NH ghi chú "Không theo bộ lọc Client / Brand"). */
export function hasScopeFilter(f: Pick<FinanceFilters, "client" | "brand">): boolean {
  return !!(f.client || f.brand);
}

// ---------- Lọc trong bộ nhớ (giá trị đã tính sẵn) ----------

/** Payment Status (chữ) khớp mã lọc? null = không lọc. */
export function invoiceStatusMatches(code: string | null, paymentStatus: string): boolean {
  if (!code) return true;
  return INVOICE_STATUS_TEXT[code as InvoiceStatusCode] === paymentStatus;
}

/** Client / Brand của 1 dòng (đã suy ra) khớp bộ lọc? id → đúng id; "none" → dòng không có; null → mọi dòng. */
export function scopeValueMatches(filter: string | null, value: string | null | undefined): boolean {
  if (!filter) return true;
  if (filter === FIN_NONE) return !value;
  return value === filter;
}

/** Như scopeValueMatches cho dòng có NHIỀU Client (dự án gắn nhiều khách). */
export function scopeListMatches(filter: string | null, values: readonly string[]): boolean {
  if (!filter) return true;
  if (filter === FIN_NONE) return values.length === 0;
  return values.includes(filter);
}
