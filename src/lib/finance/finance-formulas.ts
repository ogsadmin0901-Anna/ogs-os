import { legReachesOgs } from "@/lib/finance/finance-catalog";

// Công thức tự tính của Finance (OGS-69 spec mục 5) — KHUNG, OGS đối soát công thức thật sau: sửa công thức chỉ sửa ở file này.
// THUẦN (không DB, không giờ hệ thống): "hôm nay" do người gọi truyền vào (UTC-midnight của ngày lịch VN — vnDateOnly()).
// Ngày = Date UTC-midnight (quy ước cột @db.Date — src/lib/vn-time.ts). Tiền = số nguyên VND. Test: finance-formulas.test.ts.

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const PAYMENT_STATUS = {
  PAID: "Đã thu",
  OVERDUE: "Quá hạn",
  PARTIAL: "Thu một phần",
  UNPAID: "Chưa thu",
  /** Chỉ ở cấp hợp đồng. */
  NO_INVOICE: "Chưa có hóa đơn",
} as const;
export type PaymentStatus = (typeof PAYMENT_STATUS)[keyof typeof PAYMENT_STATUS];

/**
 * Số tháng hợp đồng = (năm KT − năm BĐ) × 12 + (tháng KT − tháng BĐ) + 1 — tính cả tháng đầu và tháng cuối.
 * Thiếu 1 trong 2 ngày → null (để trống).
 */
export function contractMonths(startDate: Date | null | undefined, endDate: Date | null | undefined): number | null {
  if (!startDate || !endDate) return null;
  return (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + (endDate.getUTCMonth() - startDate.getUTCMonth()) + 1;
}

/** Tiền gồm VAT = trước VAT × (1 + VAT%) — làm tròn về đồng. */
export function withVat(amountExVat: number, vatRatePercent: number): number {
  return Math.round((amountExVat * (100 + vatRatePercent)) / 100);
}

/**
 * OGS-203: tiền trước VAT từ Invoice Total (gồm VAT) người dùng nhập. Chọn số nguyên gần Total / (1 + VAT%) nhất mà tính ngược lại
 * (withVat) ra ĐÚNG Total — để cột Gồm VAT của bảng khớp số đã nhập; không có số nào khớp (hiếm, do làm tròn) → số gần nhất.
 */
export function exVatFromGross(gross: number, vatRatePercent: number): number {
  const base = Math.round((gross * 100) / (100 + vatRatePercent));
  for (const c of [base, base - 1, base + 1]) if (c >= 0 && withVat(c, vatRatePercent) === gross) return c;
  return Math.max(0, base);
}

/** COGS = tổng tiền trước VAT của các Khoản chi gắn hợp đồng. */
export function cogsOf(expenses: readonly { amountExVat: number }[]): number {
  return expenses.reduce((sum, e) => sum + e.amountExVat, 0);
}

/** OGS Profit = Giá trị trước VAT − COGS. */
export function ogsProfit(valueExVat: number, cogs: number): number {
  return valueExVat - cogs;
}

/** % COGS = COGS ÷ Giá trị trước VAT (tỉ lệ, 0.25 = 25%). Giá trị bằng 0 → null (để trống). */
export function cogsRatio(cogs: number, valueExVat: number): number | null {
  if (!valueExVat) return null;
  return cogs / valueExVat;
}

export interface LegFact {
  route: string;
  amount: number;
  /** Chiều của BNK được nối; null = chưa nối BNK. */
  bankDirection: string | null;
}

/** Chặng được tính "đã về OGS": đích là OGS VÀ đã nối BNK chiều Vào. */
export function legCountsAsReceived(leg: LegFact): boolean {
  return legReachesOgs(leg.route) && leg.bankDirection === "IN";
}

/** Đã về OGS của 1 hóa đơn = tổng các chặng có đích OGS và có nối BNK chiều Vào. */
export function receivedByOgs(legs: readonly LegFact[]): number {
  return legs.reduce((sum, l) => (legCountsAsReceived(l) ? sum + l.amount : sum), 0);
}

/** Số ngày giữa 2 ngày lịch (b − a). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

/** Days Overdue = hôm nay − Hạn thanh toán, chỉ khi Outstanding > 0; nhỏ nhất 0. Không có hạn → 0. */
export function daysOverdue(dueDate: Date | null | undefined, today: Date, outstanding: number): number {
  if (!dueDate || outstanding <= 0) return 0;
  return Math.max(0, daysBetween(dueDate, today));
}

/** Payment Status, xét lần lượt: Đã thu (Outstanding ≤ 0) → Quá hạn (Days Overdue > 0) → Thu một phần (đã về > 0) → Chưa thu. */
export function paymentStatus(facts: { outstanding: number; daysOverdue: number; received: number }): PaymentStatus {
  if (facts.outstanding <= 0) return PAYMENT_STATUS.PAID;
  if (facts.daysOverdue > 0) return PAYMENT_STATUS.OVERDUE;
  if (facts.received > 0) return PAYMENT_STATUS.PARTIAL;
  return PAYMENT_STATUS.UNPAID;
}

export interface InvoiceInput {
  amountExVat: number;
  vatRate: number;
  dueDate: Date | null;
  legs: readonly LegFact[];
}

export interface InvoiceFacts {
  /** Tiền gồm VAT. */
  gross: number;
  /** Đã về OGS. */
  received: number;
  /** Outstanding = gồm VAT − Đã về OGS (âm khi thu thừa). */
  outstanding: number;
  daysOverdue: number;
  status: PaymentStatus;
  /** Tổng chặng về OGS vượt tiền gồm VAT — vẫn lưu, chỉ cảnh báo. */
  overReceived: boolean;
}

export function invoiceFacts(invoice: InvoiceInput, today: Date): InvoiceFacts {
  const gross = withVat(invoice.amountExVat, invoice.vatRate);
  const received = receivedByOgs(invoice.legs);
  const outstanding = gross - received;
  const overdue = daysOverdue(invoice.dueDate, today, outstanding);
  return {
    gross,
    received,
    outstanding,
    daysOverdue: overdue,
    status: paymentStatus({ outstanding, daysOverdue: overdue, received }),
    overReceived: received > gross,
  };
}

/** Tổng các chặng có đích OGS (kể cả chưa nối BNK) vượt tiền gồm VAT → cảnh báo khi lưu chặng. */
export function ogsLegsExceedGross(legs: readonly Pick<LegFact, "route" | "amount">[], gross: number): boolean {
  return legs.reduce((sum, l) => (legReachesOgs(l.route) ? sum + l.amount : sum), 0) > gross;
}

export interface ContractInput {
  valueExVat: number;
  vatRate: number;
  startDate: Date | null;
  endDate: Date | null;
  /** Khoản chi gắn trực tiếp hợp đồng này. */
  expenses: readonly { amountExVat: number }[];
  /** Hóa đơn của hợp đồng + hóa đơn của các phụ lục (đã tính bằng invoiceFacts). */
  invoices: readonly InvoiceFacts[];
}

export interface ContractFacts {
  months: number | null;
  /** Contract Value gồm VAT. */
  gross: number;
  cogs: number;
  profit: number;
  /** Tỉ lệ; null khi giá trị trước VAT = 0. */
  cogsRatio: number | null;
  received: number;
  outstanding: number;
  daysOverdue: number;
  status: PaymentStatus;
  invoiceCount: number;
}

export function contractFacts(contract: ContractInput): ContractFacts {
  const cogs = cogsOf(contract.expenses);
  const outstanding = contract.invoices.reduce((sum, i) => sum + i.outstanding, 0);
  const received = contract.invoices.reduce((sum, i) => sum + i.received, 0);
  const overdue = contract.invoices.reduce((max, i) => Math.max(max, i.daysOverdue), 0);
  return {
    months: contractMonths(contract.startDate, contract.endDate),
    gross: withVat(contract.valueExVat, contract.vatRate),
    cogs,
    profit: ogsProfit(contract.valueExVat, cogs),
    cogsRatio: cogsRatio(cogs, contract.valueExVat),
    received,
    outstanding,
    daysOverdue: overdue,
    status: contract.invoices.length === 0 ? PAYMENT_STATUS.NO_INVOICE : paymentStatus({ outstanding, daysOverdue: overdue, received }),
    invoiceCount: contract.invoices.length,
  };
}
