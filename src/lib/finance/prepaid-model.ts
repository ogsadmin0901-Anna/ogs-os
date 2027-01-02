// OGS-448 (Anna chốt 02/01/2027 18:48 «Thêm vào 0614», nhắc 19:53): PHÂN BỔ CHI PHÍ TRẢ TRƯỚC. THUẦN — test: prepaid-model.test.ts.
//
// Khoản chi trả trước (TK 242 — vd thuê văn phòng trả trước 36 tháng) KHÔNG đưa cả số vào P&L tháng chi: chia đều số tiền P&L của khoản
// (trước VAT + phí ngoại tệ — pnlExpenseAmountOf) cho «Số tháng phân bổ», từ «Phân bổ từ tháng», mỗi tháng 1 phần vào dòng Chi phí G&A (như dòng
// «Phân bổ chi phí trả trước» của sheet 08 FO). Không làm tròn từng tháng (số lẻ đồng để nguyên, màn hình / file xuất tự làm tròn khi hiện)
// → tổng các tháng = đúng số tiền, cộng năm khớp FO (vd 20.280.000 / 36 = 563.333,33 ₫/tháng).
//  - Khoản chi có đủ 2 ô (prepaid_months > 0 + prepaid_start_month) = khoản phân bổ: P&L đọc qua PREPAID_EXPENSE_WHERE (finance-scope.ts), bỏ
//    qua cờ «Không ghi P&L» và Ghi P&L của Sub-category (242 = Không) — chính vì các cờ đó mà khoản trả trước trước đây không lên P&L. Tiền gửi
//    / đầu tư TK 1281 vẫn không bao giờ lên P&L. PNL_EXPENSE_WHERE (đếm cả số theo ngày chi) loại khoản phân bổ để không đếm 2 lần.
//  - Khoản TK 242 chưa nhập số tháng → vẫn không lên P&L như trước (bản xem trước OGS-448 liệt kê để FO nhập).
//  - Dòng P&L: luôn Chi phí G&A, Cost Center giữ của khoản chi (bộ lọc CC vẫn đúng). Chờ duyệt / Đã duyệt: theo luật chung của P&L (tính cả Chờ duyệt).

import { INVESTMENT_ACCOUNT_CODE } from "@/lib/finance/finance-catalog";

/** Tài khoản chi phí trả trước (FO ghi ở Account override hoặc Sub-category). */
export const PREPAID_ACCOUNT_CODE = "242";
/** Category dòng Chi phí G&A — phần phân bổ mỗi tháng luôn vào dòng này. */
export const PREPAID_PNL_CATEGORY_ID = "fincat_ga";
/** Số tháng phân bổ tối đa (10 năm). */
export const PREPAID_MAX_MONTHS = 120;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** "YYYY-MM" hợp lệ (năm 2000–2100). */
export function isMonthKey(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = MONTH_RE.exec(v);
  return !!m && Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
}

/** "2026-10" + 3 → "2027-01" (n có thể âm). */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** Tháng cuối của lịch phân bổ (gồm cả tháng đầu): "2026-10" + 36 tháng → "2029-09". */
export function prepaidEndMonth(startMonth: string, months: number): string {
  return addMonths(startMonth, months - 1);
}

export interface PrepaidPlan {
  /** Số tiền P&L của khoản (trước VAT + phí ngoại tệ). */
  amount: number;
  months: number;
  /** "YYYY-MM". */
  startMonth: string;
}

/** Lịch phân bổ đủ (có số tháng > 0 và tháng bắt đầu hợp lệ). */
export function isPrepaidPlan(p: { months: number | null | undefined; startMonth: string | null | undefined }): boolean {
  return typeof p.months === "number" && Number.isInteger(p.months) && p.months > 0 && isMonthKey(p.startMonth);
}

/** Phần phân bổ mỗi tháng (không làm tròn). */
export function prepaidMonthlyAmount(amount: number, months: number): number {
  return months > 0 ? amount / months : 0;
}

/** Các tháng có phần phân bổ nằm trong [fromMonth, toMonth] (gồm 2 đầu), tăng dần. Lịch không đủ → []. */
export function prepaidSlices(p: PrepaidPlan, fromMonth: string, toMonth: string): { month: string; amount: number }[] {
  if (!isPrepaidPlan(p) || !isMonthKey(fromMonth) || !isMonthKey(toMonth)) return [];
  const per = prepaidMonthlyAmount(p.amount, p.months);
  const out: { month: string; amount: number }[] = [];
  for (let i = 0; i < p.months; i++) {
    const month = addMonths(p.startMonth, i);
    if (month > toMonth) break;
    if (month >= fromMonth) out.push({ month, amount: per });
  }
  return out;
}

/** Tổng phân bổ vào các tháng [fromMonth, toMonth]. */
export function prepaidAmountInRange(p: PrepaidPlan, fromMonth: string, toMonth: string): number {
  return prepaidSlices(p, fromMonth, toMonth).reduce((s, x) => s + x.amount, 0);
}

/** Mọi tháng của lịch phân bổ (để kiểm khóa kỳ khi đổi lịch). Lịch không đủ → []. */
export function prepaidMonths(p: { months: number | null; startMonth: string | null }): string[] {
  if (!isPrepaidPlan(p)) return [];
  return Array.from({ length: p.months! }, (_, i) => addMonths(p.startMonth!, i));
}

/** Khoản chi thuộc TK 242 (chi phí trả trước) — theo Account override hoặc Sub-category. */
export function isPrepaidAccount(accountOverride: string | null | undefined, subAccountCode: string | null | undefined): boolean {
  return (accountOverride ?? "").trim() === PREPAID_ACCOUNT_CODE || (subAccountCode ?? "").trim() === PREPAID_ACCOUNT_CODE;
}

/** Tiền gửi / đầu tư 1281 — không phân bổ vào P&L dù có nhập số tháng. */
export function isInvestmentAccount(accountOverride: string | null | undefined, subAccountCode: string | null | undefined): boolean {
  return (accountOverride ?? "").trim() === INVESTMENT_ACCOUNT_CODE || (subAccountCode ?? "").trim() === INVESTMENT_ACCOUNT_CODE;
}

/**
 * Ô form «Số tháng phân bổ» / «Phân bổ từ tháng» → giá trị lưu. Số tháng trống / 0 → không phân bổ (cả 2 ô null). Có số tháng mà tháng bắt
 * đầu trống → lấy tháng của Ngày chi. Trả chuỗi lỗi (tiếng Việt) khi không hợp lệ.
 */
export function normalizePrepaid(
  input: { months: number | null | undefined; startMonth: string | null | undefined },
  expenseDate: string,
): { ok: true; months: number | null; startMonth: string | null } | { ok: false; error: string } {
  const months = input.months ?? null;
  if (months === null || months === 0) return { ok: true, months: null, startMonth: null };
  if (!Number.isInteger(months) || months < 1 || months > PREPAID_MAX_MONTHS) {
    return { ok: false, error: `Số tháng phân bổ phải là số nguyên từ 1 đến ${PREPAID_MAX_MONTHS}` };
  }
  const start = (input.startMonth ?? "").trim() || expenseDate.slice(0, 7);
  if (!isMonthKey(start)) return { ok: false, error: "Tháng bắt đầu phân bổ không hợp lệ" };
  return { ok: true, months, startMonth: start };
}

/** Tháng đầu / cuối dạng "MM/YYYY" (ô Dòng P&L ở chi tiết khoản chi: «36 tháng, 10/2026 – 09/2029»). */
export function prepaidRangeText(p: { months: number; startMonth: string }): { from: string; to: string } {
  const mmYyyy = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
  return { from: mmYyyy(p.startMonth), to: mmYyyy(prepaidEndMonth(p.startMonth, p.months)) };
}

/** Phần phân bổ → dữ liệu vào buildPnlReport (pnl-model.ts PnlExpenseFact): luôn dòng Chi phí G&A, giữ Cost Center của khoản chi. */
export function prepaidPnlFact(s: { amount: number; ccCode: string | null }): { amountExVat: number; hasContract: boolean; ccCode: string | null; categoryId: string } {
  return { amountExVat: s.amount, hasContract: false, ccCode: s.ccCode, categoryId: PREPAID_PNL_CATEGORY_ID };
}
