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

// ---------- Bank Reconciliation — bảng MAT (OGS-202) ----------
// Bảng chỉ để xem, DỰNG KHI XEM từ liên kết sẵn có (không lưu): chặng thu của hóa đơn nối giao dịch NH (tiền vào), khoản chi nối giao
// dịch NH (tiền ra). Mỗi liên kết = 1 dòng; giao dịch chưa nối chứng từ nào = 1 dòng "Chưa khớp" (Doc Type / Doc_ID trống).

/** Line Status (mã trên URL / API). Chữ: messages components.finance.recon.lineStatus.<mã>. */
export const LINE_STATUSES = ["UNMATCHED", "PARTIAL", "MATCHED"] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];

/**
 * Line Status của 1 giao dịch NH: chưa nối chứng từ nào → Chưa khớp; tổng tiền các chứng từ nối vào < số tiền giao dịch → Khớp một phần;
 * còn lại (bằng — hoặc vượt, chỉ có ở dữ liệu lỗi) → Đã khớp.
 */
export function lineStatusOf(bankAmount: number, linkedAmounts: readonly number[]): LineStatus {
  if (linkedAmounts.length === 0) return "UNMATCHED";
  const linked = linkedAmounts.reduce((s, n) => s + n, 0);
  return linked < bankAmount ? "PARTIAL" : "MATCHED";
}

export type MatDocType = "INVOICE" | "EXPENSE";

export interface MatBankInput {
  id: string;
  code: string;
  amount: number;
  /** Chặng thu đang nối (theo thứ tự hiện). */
  legs: readonly { id: string; amount: number; invoiceId: string; invoiceCode: string }[];
  /** Khoản chi đang nối; `amount` = số tiền khoản chi (gồm VAT). */
  expenses: readonly { id: string; code: string; amount: number }[];
}

export interface MatRow {
  /** Khoá dòng (duy nhất trong bảng). */
  key: string;
  /** Mã lần thu (id chặng thu) hoặc mã khoản chi; null khi Chưa khớp. */
  matchId: string | null;
  bankId: string;
  /** Bank_Txn_ID = mã giao dịch NH (BNK-YYYY-####). */
  bankCode: string;
  docType: MatDocType | null;
  /** Id bản ghi chứng từ (để mở chi tiết); null khi Chưa khớp. */
  docRecordId: string | null;
  /** Doc_ID = mã hóa đơn (INV-…) hoặc mã khoản chi (EXP-…). */
  docId: string | null;
  /** Amount matched = số tiền của lần thu / của khoản chi; null khi Chưa khớp. */
  amount: number | null;
  /** Line Status của GIAO DỊCH (mọi dòng của 1 giao dịch cùng mức). */
  lineStatus: LineStatus;
}

/** Dựng các dòng MAT theo thứ tự giao dịch đã cho; trong 1 giao dịch: chặng thu trước, khoản chi sau. */
export function buildMatRows(banks: readonly MatBankInput[]): MatRow[] {
  const rows: MatRow[] = [];
  for (const b of banks) {
    const status = lineStatusOf(b.amount, [...b.legs.map((l) => l.amount), ...b.expenses.map((e) => e.amount)]);
    const base = { bankId: b.id, bankCode: b.code, lineStatus: status };
    if (b.legs.length === 0 && b.expenses.length === 0) {
      rows.push({ ...base, key: `bank:${b.id}`, matchId: null, docType: null, docRecordId: null, docId: null, amount: null });
      continue;
    }
    for (const l of b.legs) {
      rows.push({ ...base, key: `leg:${l.id}`, matchId: l.id, docType: "INVOICE", docRecordId: l.invoiceId, docId: l.invoiceCode, amount: l.amount });
    }
    for (const e of b.expenses) {
      rows.push({ ...base, key: `exp:${b.id}:${e.id}`, matchId: e.code, docType: "EXPENSE", docRecordId: e.id, docId: e.code, amount: e.amount });
    }
  }
  return rows;
}

/** Lọc theo Line Status (null = Tất cả). */
export function filterMatRows(rows: readonly MatRow[], status: LineStatus | null): MatRow[] {
  return status ? rows.filter((r) => r.lineStatus === status) : [...rows];
}

export function isLineStatus(value: unknown): value is LineStatus {
  return typeof value === "string" && (LINE_STATUSES as readonly string[]).includes(value);
}

// ---------- AR & AP Tracker — tuổi nợ (OGS-202) ----------
// AR = hóa đơn còn nợ > 0, theo Hạn thanh toán của hóa đơn. AP = khoản chi chưa nối giao dịch NH chiều Ra, còn phải trả = số tiền khoản chi
// (gồm VAT), theo Hạn thanh toán của khoản chi (due_date). Số ngày quá hạn dùng lại daysOverdue (đến hạn hôm nay = 0).

/** 4 khoảng (Anna 21/12). Chữ: messages components.finance.arap.bucket.<mã>. */
export const AGING_BUCKETS = ["NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

/** Khoảng theo số ngày quá hạn: 0 (chưa đến hạn, đến hạn hôm nay, không có hạn) · 1–30 · 31–60 · trên 60. */
export function agingBucketOf(daysOverdueValue: number): AgingBucket {
  if (daysOverdueValue <= 0) return "NOT_DUE";
  if (daysOverdueValue <= 30) return "OVERDUE_1_30";
  if (daysOverdueValue <= 60) return "OVERDUE_31_60";
  return "OVERDUE_60_PLUS";
}

/** Màu cảnh báo: chỉ khoản còn nợ > 0 và có hạn. Đỏ = đã quá hạn hoặc đến hạn hôm nay; cam = còn 1–7 ngày; còn lại không tô. */
export type DueTone = "red" | "orange" | null;

export function dueToneOf(dueDate: Date | null | undefined, today: Date, outstanding: number): DueTone {
  if (!dueDate || outstanding <= 0) return null;
  const daysLeft = daysBetween(today, dueDate);
  if (daysLeft <= 0) return "red";
  if (daysLeft <= 7) return "orange";
  return null;
}

export interface AgingInput {
  id: string;
  code: string;
  /** Đối tượng hiện ở dòng (hợp đồng của hóa đơn / nhà cung cấp, nội dung của khoản chi). */
  label: string | null;
  dueDate: Date | null;
  outstanding: number;
}

export interface AgingRow {
  id: string;
  code: string;
  label: string | null;
  /** "YYYY-MM-DD" | null. */
  dueDate: string | null;
  outstanding: number;
  daysOverdue: number;
  /** Số ngày còn tới hạn (âm = đã quá hạn); null khi không có hạn. */
  daysLeft: number | null;
  bucket: AgingBucket;
  tone: DueTone;
}

export interface AgingBucketView {
  key: AgingBucket;
  total: number;
  count: number;
}

export interface AgingView {
  /** 4 khoảng đúng thứ tự AGING_BUCKETS (khoảng rỗng vẫn có, tổng 0). */
  buckets: AgingBucketView[];
  /** Các khoản còn nợ > 0: khoảng quá hạn lâu nhất trước, trong khoảng theo hạn (cũ trước; không có hạn cuối), rồi theo mã. */
  rows: AgingRow[];
  total: number;
}

const dayText = (d: Date) => d.toISOString().slice(0, 10);

export function buildAging(items: readonly AgingInput[], today: Date): AgingView {
  const rows: AgingRow[] = items
    .filter((i) => i.outstanding > 0)
    .map((i) => {
      const overdue = daysOverdue(i.dueDate, today, i.outstanding);
      return {
        id: i.id,
        code: i.code,
        label: i.label,
        dueDate: i.dueDate ? dayText(i.dueDate) : null,
        outstanding: i.outstanding,
        daysOverdue: overdue,
        daysLeft: i.dueDate ? daysBetween(today, i.dueDate) : null,
        bucket: agingBucketOf(overdue),
        tone: dueToneOf(i.dueDate, today, i.outstanding),
      };
    });
  const order = (b: AgingBucket) => AGING_BUCKETS.indexOf(b);
  rows.sort(
    (a, b) =>
      order(b.bucket) - order(a.bucket) ||
      (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") ||
      a.code.localeCompare(b.code),
  );
  const buckets = AGING_BUCKETS.map((key) => {
    const inBucket = rows.filter((r) => r.bucket === key);
    return { key, total: inBucket.reduce((s, r) => s + r.outstanding, 0), count: inBucket.length };
  });
  return { buckets, rows, total: rows.reduce((s, r) => s + r.outstanding, 0) };
}
