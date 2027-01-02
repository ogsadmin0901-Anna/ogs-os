import { COMPANY_START_MONTH } from "@/lib/company-start";
import { RECON_AMOUNT_TOLERANCE, RECON_DATE_TOLERANCE_DAYS, dayGap, type DocType, type MonthRow } from "@/lib/finance/bank-sheet06-model";
import type { Sheet05Record } from "@/lib/finance/bank-sheet05-model";
import { bankBalanceOf } from "@/lib/finance/bank-balance-model";
import { fullYearOf, inPeriod, isYearPeriod, missingMonthsOf, yearMonths } from "@/lib/finance/finance-year-period";

// OGS-404 — tab "Ngân hàng & Đối soát" của /finance (FIN Studio V4): gộp Giao dịch NH + Đối soát thành 1 tab, 2 sub-tab.
// THUẦN (không DB, không giờ hệ thống), dùng chung server + client. Test: bank-tab-model.test.ts.
//  - 4 trạng thái đối soát CHỈ hiện trên màn (file Xuất Excel (FO) giữ công thức Khớp / Chưa khớp của sheet 05 / 06).
//  - 4 KPI theo kỳ (tháng): Số dư đầu kỳ = cuối kỳ trước trên OS; chỉ kỳ đầu tiên (01/2026) lấy Opening (sao kê) từ Bảng B sheet 06 (file
//    FO) — OGS-449, Anna 02/01/2027, thay luật "không cộng dồn" ngày 30/12. Tiền ra gồm phí + VAT phí. Cuối kỳ = Đầu kỳ + Vào − Ra. Chênh lệch = Cuối kỳ −
//    Closing sao kê: chỉ hiện, không tự điều chỉnh. MỘT hàm cho Finance và CEO Command Center: Đầu / Vào / Ra / Cuối qua bankBalanceOf (bank-balance-model.ts, OGS-401).
//  - Gợi ý khớp đơn giản: cùng số tiền (±1 ₫), ngày lệch ≤ 7 — chỉ là gợi ý, người có quyền bấm xác nhận mới tạo dòng khớp.
//  - OGS-451: giao dịch chiều Ra có 2 mức so số tiền — Money Out, và Money Out + Phí + VAT phí (giao dịch thẻ) — cho trạng thái và gợi ý.

/** Sub-tab (?sub=) — Đối soát cần thêm quyền finance.recon.view. OGS-449: + Tiền gửi & CCTG. */
export const BANK_SUBTABS = ["transactions", "reconciliation", "deposits"] as const;
export type BankSubtab = (typeof BANK_SUBTABS)[number];

// ---------- Trạng thái đối soát ----------

/** Đã khớp · Khớp một phần · Chưa khớp · Chênh lệch (đã phân bổ > số tiền). Mã trên URL ?status=. Chữ: components.finance.bankV4.status. */
export const BANK_RECON_STATUSES = ["MATCHED", "PARTIAL", "UNMATCHED", "OVER"] as const;
export type BankReconStatus = (typeof BANK_RECON_STATUSES)[number];

export function isBankReconStatus(v: unknown): v is BankReconStatus {
  return typeof v === "string" && (BANK_RECON_STATUSES as readonly string[]).includes(v);
}

/**
 * Trạng thái 1 giao dịch theo số đã phân bổ (tổng Amount matched các dòng khớp của giao dịch) so với số tiền giao dịch.
 * OGS-451 (PO chốt Q1 = A): giao dịch chiều Ra có 2 mức — Money Out (`amount`) và Money Out + Phí + VAT phí (`amountWithFees`):
 * bằng 1 trong 2 mức (±1 ₫) → Đã khớp; chưa phân bổ đồng nào → Chưa khớp; vượt mức có phí → Chênh lệch; còn lại (dưới Money Out, hoặc
 * giữa 2 mức) → Khớp một phần. Không truyền `amountWithFees` (chiều Vào / không phí) → 1 mức như cũ.
 */
export function bankReconStatusOf(allocated: number, amount: number, amountWithFees: number = amount): BankReconStatus {
  const near = (level: number) => Math.abs(allocated - level) <= RECON_AMOUNT_TOLERANCE;
  if (near(amount) || near(amountWithFees)) return "MATCHED";
  if (allocated <= 0) return "UNMATCHED";
  if (allocated > Math.max(amount, amountWithFees)) return "OVER";
  return "PARTIAL";
}

/** Phần giao dịch cần cho tab (BankRow có đủ). */
export interface BankTxnLike {
  id: string;
  code: string;
  date: string;
  direction: string;
  /** Số tiền giao dịch = Money In hoặc Money Out (1 dòng chỉ có 1 trong 2). */
  amount: number;
  account: string | null;
  counterparty: string | null;
  content: string | null;
  reference: string | null;
  sheet: Sheet05Record;
}

/** Số đã phân bổ = "Số đã khớp (auto)" của sheet 05. */
export function allocatedOf(r: Pick<BankTxnLike, "sheet">): number {
  const v = r.sheet["Số đã khớp (auto)"];
  return typeof v === "number" ? v : 0;
}

const moneyOf = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** OGS-451: mức có phí của giao dịch = Money Out + Phí + VAT phí (cột sheet 05); chiều Vào → số tiền giao dịch. Cùng luật amountWithFeesOf. */
export function amountWithFeesOfTxn(r: Pick<BankTxnLike, "sheet" | "amount">): number {
  return moneyOf(r.sheet["Money Out"]) > 0 ? r.amount + moneyOf(r.sheet["Phí"]) + moneyOf(r.sheet["VAT phí"]) : r.amount;
}

export function txnReconStatus(r: Pick<BankTxnLike, "sheet" | "amount">): BankReconStatus {
  return bankReconStatusOf(allocatedOf(r), r.amount, amountWithFeesOfTxn(r));
}

/**
 * Số còn chưa phân bổ. OGS-451: Đã khớp (theo 1 trong 2 mức) → 0; còn lại = mức có phí − đã phân bổ (âm = phân bổ vượt). Đây cũng là số
 * điền sẵn của "+ Thêm phân bổ" (form tự hạ xuống Còn phải trả của khoản chi khi chọn khoản chi).
 */
export function unallocatedOf(r: Pick<BankTxnLike, "sheet" | "amount">): number {
  if (txnReconStatus(r) === "MATCHED") return 0;
  return amountWithFeesOfTxn(r) - allocatedOf(r);
}

// ---------- Bảng Giao dịch (6 cột) ----------

/** ĐÚNG 6 cột, Mã BNK cuối. 19 cột còn lại của sheet 05 nằm trong drawer. */
export const BANK_TABLE_COLUMNS = ["date", "direction", "counterparty", "amount", "status", "code"] as const;
export type BankTableColumn = (typeof BANK_TABLE_COLUMNS)[number];

/** Nhóm 25 cột sheet 05 trong drawer (đủ 25 cột, đúng thứ tự sheet). */
export const BANK_DRAWER_GROUPS = [
  {
    key: "txn",
    columns: ["Bank_Txn_ID", "Bank Account (auto)", "Transaction Date", "Thời gian lệnh", "Reference Number", "Ngân hàng đối ứng", "TK đối ứng", "Tên đối ứng", "Description"],
  },
  {
    key: "money",
    columns: ["Money In", "Money Out", "Phí", "VAT phí", "Running Balance (sao kê)", "Running Balance (tính lại, auto)", "Lệch số dư (auto)", "Period (auto)"],
  },
  { key: "recon", columns: ["Phân loại dòng tiền", "Số đã khớp (auto)", "Matching Status (auto)", "Chứng từ khớp (auto)"] },
  { key: "other", columns: ["Review flag", "Ghi chú", "Nguồn file (auto)", "Key (auto)"] },
] as const;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

/** Ô tìm của bảng Giao dịch: mã BNK, đối tác, nội dung, số tham chiếu, tài khoản, chứng từ khớp (không phân biệt dấu / hoa thường). */
export function bankSearchMatches(query: string, r: BankTxnLike): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const docs = r.sheet["Chứng từ khớp (auto)"];
  return [r.code, r.counterparty, r.content, r.reference, r.account, typeof docs === "string" ? docs : null].some((v) => !!v && fold(v).includes(q));
}

// ---------- Bộ lọc của tab: Kỳ · Tài khoản · Trạng thái ----------

/** ?account= → tên tài khoản (1–100 ký tự) | null (= Tất cả). */
export function parseBankAccount(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.length <= 100 ? s : null;
}

/** Kỳ của tab = tháng của ngày Từ (ô Kỳ đặt Từ–Đến = đầu / cuối tháng). */
export function bankPeriodOf(from: string): string {
  return from.slice(0, 7);
}

/**
 * OGS-434: kỳ của tab từ Từ–Đến — trọn 1 năm (01/01 – 31/12) → năm "YYYY"; khoảng khác → tháng của ngày Từ (đúng bankPeriodOf cũ, link cũ
 * mở như trước).
 */
export function bankPeriodOfRange(from: string, to: string): string {
  return fullYearOf(from, to) ?? bankPeriodOf(from);
}

/** Lựa chọn của ô Kỳ: từ tháng hiện tại lùi về tháng bắt đầu (01/2026), mới trước. Kỳ đang chọn ngoài khoảng → thêm vào. */
export function bankPeriodMonths(current: string, selected?: string, start: string = COMPANY_START_MONTH): string[] {
  const out: string[] = [];
  let [y, m] = current.split("-").map(Number);
  while (`${y}-${String(m).padStart(2, "0")}` >= start && out.length < 240) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) [y, m] = [y - 1, 12];
  }
  if (selected && !out.includes(selected)) return [...out, selected].sort().reverse();
  return out;
}

/** Tài khoản có trong giao dịch (không trống), A→Z. */
export function bankAccountsOf(rows: readonly Pick<BankTxnLike, "account">[]): string[] {
  return [...new Set(rows.map((r) => r.account?.trim()).filter((a): a is string => !!a))].sort((a, b) => a.localeCompare(b, "vi"));
}

export interface BankRowFilter {
  /** Kỳ: tháng "YYYY-MM" hoặc năm "YYYY" (OGS-434). */
  month: string;
  account: string | null;
  status: BankReconStatus | null;
}

/** Lọc giao dịch theo kỳ (Transaction Date trong tháng — OGS-434: hoặc trong năm) + tài khoản + trạng thái đối soát. */
export function filterBankRows<T extends BankTxnLike>(rows: readonly T[], f: BankRowFilter): T[] {
  return rows.filter((r) => inPeriod(r.date, f.month) && (!f.account || r.account?.trim() === f.account) && (!f.status || txnReconStatus(r) === f.status));
}

// ---------- 4 KPI theo kỳ ----------

export interface BankPeriodSummary {
  month: string;
  /** Số dư đầu kỳ (kỳ đầu tiên: Opening FO; sau: cuối kỳ trước — OGS-449); null = chưa có → không tính Cuối kỳ. */
  opening: number | null;
  moneyIn: number;
  moneyOut: number;
  /** Phí + VAT phí. */
  fees: number;
  /** Tiền ra = Money Out + Phí + VAT phí. */
  totalOut: number;
  /** Cuối kỳ = Đầu kỳ + Vào − Ra; null khi chưa có Opening. */
  closing: number | null;
  /** Closing (sao kê) của tháng; null = chưa nhập. */
  statementClosing: number | null;
  /** Chênh lệch = Cuối kỳ − Closing sao kê; null khi thiếu 1 trong 2. */
  diff: number | null;
  /**
   * OGS-434 — chỉ có ở kỳ năm: tháng đã qua / đang chạy chưa có dòng ở Bảng B sheet 06 ("Chưa có dữ liệu: 12/2026"). Kỳ tháng: undefined
   * (giữ nguyên số kỳ tháng như trước).
   */
  missingMonths?: string[];
}

const numOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** KPI của 1 dòng Bảng B (hoặc tháng chưa có dòng nào) — Đầu kỳ = Opening FO của CHÍNH tháng (bảng Đối chiếu số dư sao kê từng tháng).
 * KPI của kỳ đang chọn dùng bankPeriodSummary (Đầu kỳ = cuối kỳ trước — OGS-449). */
export function periodSummaryOfRow(month: string, row: MonthRow | undefined): BankPeriodSummary {
  const { opening, moneyIn, moneyOut, fees, totalOut, closing } = bankBalanceOf(row ? [row] : [], month);
  const statementClosing = numOf(row?.record["Closing (sao kê)"]);
  return { month, opening, moneyIn, moneyOut, fees, totalOut, closing, statementClosing, diff: closing === null || statementClosing === null ? null : closing - statementClosing };
}

/**
 * 4 KPI của kỳ `month` từ Bảng B (buildSheet06B — mọi tài khoản gộp). Dùng chung Finance + CEO Command Center. OGS-449: Đầu kỳ = cuối kỳ
 * trước trên OS (kỳ đầu tiên: Opening FO) — cần đủ các tháng trước (`months` = mọi tháng).
 */
export function bankPeriodSummary(months: readonly MonthRow[], month: string): BankPeriodSummary {
  const { opening, moneyIn, moneyOut, fees, totalOut, closing } = bankBalanceOf(months, month);
  const statementClosing = numOf(months.find((m) => m.month === month)?.record["Closing (sao kê)"]);
  return { month, opening, moneyIn, moneyOut, fees, totalOut, closing, statementClosing, diff: closing === null || statementClosing === null ? null : closing - statementClosing };
}

/**
 * OGS-434 — 4 KPI của kỳ NĂM từ Bảng B: Đầu kỳ = số dư đầu tháng 01 (OGS-449: kỳ đầu tiên = Opening FO, năm sau = cuối năm trước); Vào / Ra = tổng 12
 * tháng; Cuối kỳ = Đầu + Vào − Ra — cùng hàm bankBalanceOf với Tổng quan / CEO. Closing sao kê + Chênh lệch cả năm CHỈ theo Closing tháng 12
 * (thiếu → null, không lấy tháng khác thay).
 */
export function bankYearSummary(months: readonly MonthRow[], year: string, currentMonth: string): BankPeriodSummary {
  const list = yearMonths(year);
  const { opening, moneyIn, moneyOut, fees, totalOut, closing } = bankBalanceOf(months, list[0], list[11]);
  const statementClosing = numOf(months.find((m) => m.month === list[11])?.record["Closing (sao kê)"]);
  return {
    month: year,
    opening,
    moneyIn,
    moneyOut,
    fees,
    totalOut,
    closing,
    statementClosing,
    diff: closing === null || statementClosing === null ? null : closing - statementClosing,
    missingMonths: missingMonthsOf(
      months.map((m) => m.month),
      list,
      currentMonth,
    ),
  };
}

/** OGS-434: 4 KPI của kỳ đang chọn — năm → bankYearSummary; tháng → bankPeriodSummary (y như trước). */
export function bankSummaryOfPeriod(months: readonly MonthRow[], period: string, currentMonth: string): BankPeriodSummary {
  return isYearPeriod(period) ? bankYearSummary(months, period, currentMonth) : bankPeriodSummary(months, period);
}

/** Bảng "Đối chiếu số dư sao kê" — mỗi tháng của Bảng B 1 dòng, mới trước. */
export function balanceCheckRows(months: readonly MonthRow[]): BankPeriodSummary[] {
  return [...months].sort((a, b) => b.month.localeCompare(a.month)).map((m) => periodSummaryOfRow(m.month, m));
}

// ---------- Sub-tab Đối soát ----------

export interface ReconCounts {
  MATCHED: number;
  PARTIAL: number;
  UNMATCHED: number;
  OVER: number;
  /** Số kỳ trong Bảng B có Chênh lệch ≠ 0. */
  diffMonths: number;
}

export function reconCounts(rows: readonly Pick<BankTxnLike, "sheet" | "amount">[], months: readonly MonthRow[]): ReconCounts {
  const out: ReconCounts = { MATCHED: 0, PARTIAL: 0, UNMATCHED: 0, OVER: 0, diffMonths: 0 };
  for (const r of rows) out[txnReconStatus(r)] += 1;
  out.diffMonths = balanceCheckRows(months).filter((s) => s.diff !== null && s.diff !== 0).length;
  return out;
}

/** Hàng chờ đối soát: giao dịch Chưa khớp / Khớp một phần (+ Chênh lệch — phân bổ vượt cũng cần kiểm), giữ thứ tự đã cho. */
export const QUEUE_STATUSES: readonly BankReconStatus[] = ["UNMATCHED", "PARTIAL", "OVER"];

export function reconQueue<T extends Pick<BankTxnLike, "sheet" | "amount">>(rows: readonly T[]): T[] {
  return rows.filter((r) => QUEUE_STATUSES.includes(txnReconStatus(r)));
}

// ---------- Gợi ý khớp ----------

/** 1 chứng từ có thể khớp: hóa đơn (INV, chiều Vào) / khoản chi (EXP, chiều Ra). */
export interface MatchCandidate {
  docType: Extract<DocType, "INV" | "EXP">;
  code: string;
  /** Ngày hóa đơn / ngày chi "YYYY-MM-DD"; null → không gợi ý. */
  date: string | null;
  /** Tổng gồm VAT. */
  gross: number;
  /**
   * Tổng đã khớp cho chứng từ (mọi giao dịch). OGS-451: khoản chi lấy số lớn hơn giữa Σ dòng khớp và Σ đợt chi (Đã thanh toán) → chứng từ
   * còn cần khớp không vượt Còn phải trả.
   */
  matched: number;
  /** Tên khách / nhà cung cấp / nội dung để người xem nhận ra. */
  name: string | null;
}

export interface MatchSuggestion {
  docType: MatchCandidate["docType"];
  code: string;
  date: string;
  gross: number;
  name: string | null;
  /** Chứng từ còn cần khớp. */
  docRemaining: number;
  /** Số sẽ ghi vào dòng khớp khi xác nhận = min(giao dịch còn chưa phân bổ, chứng từ còn cần khớp). */
  amount: number;
  dayGap: number;
}

export const SUGGESTION_LIMIT = 5;

/**
 * Gợi ý khớp cho 1 giao dịch: chứng từ đúng chiều (Vào → INV, Ra → EXP), ngày lệch ≤ 7, chưa khớp đủ, chưa nối với giao dịch này, và
 * cùng số tiền (±1 ₫) — tổng chứng từ = số tiền giao dịch, hoặc phần còn chưa phân bổ = phần chứng từ còn cần khớp (khớp nhiều–một).
 * OGS-451: giao dịch chiều Ra so cả 2 mức — Money Out và Money Out + Phí + VAT phí (`amountWithFees`, giao dịch thẻ: Tổng phải trả của khoản
 * chi gồm phí ngoại tệ). Số điền sẵn = min(phần chưa phân bổ tính theo mức có phí, chứng từ còn cần khớp — khoản chi: Còn phải trả).
 * Giao dịch đã khớp (1 trong 2 mức) → không gợi ý. Gần ngày trước.
 */
export function suggestMatches(
  txn: { date: string; direction: string; amount: number; amountWithFees?: number; allocated: number; linkedDocCodes: readonly string[] },
  docs: readonly MatchCandidate[],
  limit: number = SUGGESTION_LIMIT,
): MatchSuggestion[] {
  const withFees = txn.amountWithFees ?? txn.amount;
  const remaining = withFees - txn.allocated;
  if (remaining <= RECON_AMOUNT_TOLERANCE || bankReconStatusOf(txn.allocated, txn.amount, withFees) === "MATCHED") return [];
  const remainingNoFees = txn.amount - txn.allocated;
  const wanted = txn.direction === "IN" ? "INV" : "EXP";
  const linked = new Set(txn.linkedDocCodes.map((c) => c.trim().toUpperCase()));
  const same = (a: number, b: number) => Math.abs(a - b) <= RECON_AMOUNT_TOLERANCE;
  const out: MatchSuggestion[] = [];
  for (const d of docs) {
    if (d.docType !== wanted || !d.date || linked.has(d.code.trim().toUpperCase())) continue;
    const gap = dayGap(txn.date, d.date);
    if (gap > RECON_DATE_TOLERANCE_DAYS) continue;
    const docRemaining = d.gross - d.matched;
    if (docRemaining <= RECON_AMOUNT_TOLERANCE) continue;
    const sameAmount = same(d.gross, txn.amount) || same(d.gross, withFees) || same(docRemaining, remaining) || same(docRemaining, remainingNoFees);
    if (!sameAmount) continue;
    out.push({ docType: d.docType, code: d.code, date: d.date, gross: d.gross, name: d.name, docRemaining, amount: Math.min(remaining, docRemaining), dayGap: gap });
  }
  return out.sort((a, b) => a.dayGap - b.dayGap || a.code.localeCompare(b.code)).slice(0, limit);
}

/** Khoảng ngày tìm chứng từ cho gợi ý: Transaction Date ± 7 ngày ("YYYY-MM-DD"). */
export function suggestionRange(date: string): { from: string; to: string } {
  const base = Date.parse(`${date}T00:00:00Z`);
  const day = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: iso(base - RECON_DATE_TOLERANCE_DAYS * day), to: iso(base + RECON_DATE_TOLERANCE_DAYS * day) };
}
