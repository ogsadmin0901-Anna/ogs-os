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

/**
 * OGS-405: đợt thu tự tạo khi xác nhận khớp INV (bank-match-sync.ts legForBankMatch) — thêm chặng `next` vào các chặng sẵn có của hóa đơn
 * thì tổng chặng về OGS có vượt tiền gồm VAT không. Vượt → CHẶN (khác form chặng thu chỉ cảnh báo): tránh trừ AR 2 lần khi hóa đơn đã có
 * chặng nhập tay cho cùng khoản tiền.
 */
export function matchLegExceedsGross(
  legs: readonly Pick<LegFact, "route" | "amount">[],
  next: Pick<LegFact, "route" | "amount">,
  gross: number,
): boolean {
  return ogsLegsExceedGross([...legs, next], gross);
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

// ---------- Bank Reconciliation — Line Status (OGS-202 → OGS-250) ----------
// OGS-250: bảng khớp lưu riêng (fin_bank_match); cách tính Line Status / Matching Status ở src/lib/finance/bank-sheet06-model.ts.

/** Line Status (mã trên URL / API): MATCHED = "Khớp", UNMATCHED = "Chưa khớp". Chữ: messages components.finance.recon.lineStatus.<mã>. */
export const LINE_STATUSES = ["MATCHED", "UNMATCHED"] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];

export function isLineStatus(value: unknown): value is LineStatus {
  return typeof value === "string" && (LINE_STATUSES as readonly string[]).includes(value);
}

// ---------- AR & AP Tracker — tuổi nợ (OGS-202) ----------
// AR = hóa đơn còn nợ > 0, theo Hạn thanh toán của hóa đơn. AP (OGS-403) = khoản chi đã duyệt còn phải trả = gồm VAT − Σ đợt chi, theo Hạn
// thanh toán của khoản chi (due_date). Số ngày quá hạn dùng lại daysOverdue (đến hạn hôm nay = 0). "Hôm nay" = ngày báo cáo (as-of, OGS-405).

/**
 * 5 khoảng (Anna 21/12 + OGS-405): Chưa đến hạn · Quá hạn 1–30 · 31–60 · trên 60 · Không có hạn. Tổng 5 khoảng = Tổng còn nợ.
 * Chữ: messages components.finance.arap.bucket.<mã>.
 */
export const AGING_BUCKETS = ["NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS", "NO_DUE_DATE"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

/** OGS-405: 3 khoảng quá hạn (Quá hạn = tổng 3 khoảng này — không gồm "Không có hạn"). */
export const OVERDUE_BUCKETS: readonly AgingBucket[] = ["OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS"];

/** OGS-405: "Sắp đến hạn" = còn 0–7 ngày tới hạn (gồm đến hạn hôm nay) — chỉ số con của "Chưa đến hạn", không cộng thêm vào tổng. */
export const DUE_SOON_MAX_DAYS = 7;

/**
 * Khoảng theo số ngày quá hạn: 0 (chưa đến hạn, đến hạn hôm nay) · 1–30 · 31–60 · trên 60. OGS-405: không có hạn → "Không có hạn"
 * (trước đây gộp vào "Chưa đến hạn").
 */
export function agingBucketOf(daysOverdueValue: number, hasDueDate = true): AgingBucket {
  if (!hasDueDate) return "NO_DUE_DATE";
  if (daysOverdueValue <= 0) return "NOT_DUE";
  if (daysOverdueValue <= 30) return "OVERDUE_1_30";
  if (daysOverdueValue <= 60) return "OVERDUE_31_60";
  return "OVERDUE_60_PLUS";
}

/** OGS-405: khoản còn nợ > 0, có hạn, còn 0–7 ngày tới hạn. */
export function isDueSoon(daysLeft: number | null, outstanding: number): boolean {
  return outstanding > 0 && daysLeft !== null && daysLeft >= 0 && daysLeft <= DUE_SOON_MAX_DAYS;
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

/** OGS-405: 1 đợt thu (chặng thu về OGS của hóa đơn) / đợt chi (khoản chi) — hiện ở drawer Tab 6. */
export interface ArApAllocation {
  /** "YYYY-MM-DD". */
  date: string;
  amount: number;
  /** Mã giao dịch NH (BNK) nối với đợt; null = chưa nối. */
  bankCode: string | null;
  /** Đã trừ vào Còn nợ tại ngày báo cáo (đợt thu: về OGS + nối NH chiều Vào; cả 2: ngày ≤ ngày báo cáo khi xem ngày cũ). */
  counted: boolean;
  note: string | null;
}

/** OGS-405: AR thương mại = hóa đơn loại Dịch vụ; AR khác = Đặt cọc, Thu hộ 3388, Thu nhập tài chính, Thu nhập khác. */
export type ArKind = "TRADE" | "OTHER";

/** OGS-405: thông tin thêm của 1 khoản cho bảng 8 cột + drawer Tab 6 (Tổng quan / CEO không dùng). */
export interface ArApDetail {
  /** Client (AR) / Nhà cung cấp (AP). */
  party: string | null;
  /** Id khách (AR) / nhà cung cấp (AP) — lọc theo NCC. */
  partyId: string | null;
  /** Nội dung. */
  content: string | null;
  /** PIC: AR = người phụ trách Hợp đồng, trống thì PIC của Brand; AP = người tạo khoản chi. null → "—". */
  pic: string | null;
  /** Chỉ AR. */
  arKind: ArKind | null;
  /** Loại doanh thu (AR) — mã FinRevenueType. */
  revenueType: string | null;
  /** Tổng nghĩa vụ gồm VAT. */
  gross: number;
  /** Σ đợt thu / đợt chi đã trừ tại ngày báo cáo. */
  allocated: number;
  /** Mọi đợt thu / đợt chi (kể cả đợt sau ngày báo cáo — counted = false), theo ngày. */
  allocations: ArApAllocation[];
}

export interface AgingInput {
  id: string;
  code: string;
  /** Đối tượng hiện ở dòng (hợp đồng của hóa đơn / nhà cung cấp, nội dung của khoản chi). */
  label: string | null;
  dueDate: Date | null;
  outstanding: number;
  /** OGS-405: thông tin thêm cho Tab 6 — đi nguyên sang dòng. */
  detail?: ArApDetail;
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
  /** OGS-405: còn 0–7 ngày tới hạn (nằm trong "Chưa đến hạn"). */
  dueSoon: boolean;
  detail?: ArApDetail;
}

export interface AgingBucketView {
  key: AgingBucket;
  total: number;
  count: number;
}

export interface AgingSummary {
  /** 5 khoảng đúng thứ tự AGING_BUCKETS (khoảng rỗng vẫn có, tổng 0). Tổng các khoảng = total. */
  buckets: AgingBucketView[];
  /** OGS-405: "Sắp đến hạn" (0–7 ngày) — phần nằm trong "Chưa đến hạn", không cộng thêm vào total. */
  dueSoon: { total: number; count: number };
  total: number;
}

export interface AgingView extends AgingSummary {
  /** Các khoản còn nợ > 0: khoảng quá hạn lâu nhất trước, trong khoảng theo hạn (cũ trước; không có hạn cuối), rồi theo mã. */
  rows: AgingRow[];
}

const dayText = (d: Date) => d.toISOString().slice(0, 10);

/** Mức nặng để sắp dòng: quá hạn lâu nhất trước … chưa đến hạn, không có hạn cuối cùng. */
const SEVERITY: Record<AgingBucket, number> = { OVERDUE_60_PLUS: 0, OVERDUE_31_60: 1, OVERDUE_1_30: 2, NOT_DUE: 3, NO_DUE_DATE: 4 };

/**
 * OGS-405: cộng tuổi nợ của 1 nhóm dòng (đã tính bằng buildAging) — Tab 6 dùng cho KPI theo bộ lọc / theo bảng (thương mại, khác). Không
 * tính lại còn nợ / khoảng — chỉ cộng.
 */
export function summarizeAging(rows: readonly AgingRow[]): AgingSummary {
  const buckets = AGING_BUCKETS.map((key) => {
    const inBucket = rows.filter((r) => r.bucket === key);
    return { key, total: inBucket.reduce((s, r) => s + r.outstanding, 0), count: inBucket.length };
  });
  const soon = rows.filter((r) => r.dueSoon);
  return {
    buckets,
    dueSoon: { total: soon.reduce((s, r) => s + r.outstanding, 0), count: soon.length },
    total: rows.reduce((s, r) => s + r.outstanding, 0),
  };
}

export function buildAging(items: readonly AgingInput[], today: Date): AgingView {
  const rows: AgingRow[] = items
    .filter((i) => i.outstanding > 0)
    .map((i) => {
      const overdue = daysOverdue(i.dueDate, today, i.outstanding);
      const daysLeft = i.dueDate ? daysBetween(today, i.dueDate) : null;
      const row: AgingRow = {
        id: i.id,
        code: i.code,
        label: i.label,
        dueDate: i.dueDate ? dayText(i.dueDate) : null,
        outstanding: i.outstanding,
        daysOverdue: overdue,
        daysLeft,
        bucket: agingBucketOf(overdue, !!i.dueDate),
        tone: dueToneOf(i.dueDate, today, i.outstanding),
        dueSoon: isDueSoon(daysLeft, i.outstanding),
      };
      if (i.detail) row.detail = i.detail;
      return row;
    });
  rows.sort(
    (a, b) =>
      SEVERITY[a.bucket] - SEVERITY[b.bucket] ||
      (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") ||
      a.code.localeCompare(b.code),
  );
  return { ...summarizeAging(rows), rows };
}
