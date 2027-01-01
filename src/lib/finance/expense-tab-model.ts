// OGS-403 — Tab "Chi phí & Thanh toán" của /finance theo FIN Studio V4. THUẦN (không DB, không giờ hệ thống — "hôm nay" do người gọi
// truyền), dùng chung trang, action, file xuất và test (expense-tab-model.test.ts).
//  - Duyệt (lưu DB, fin_expense.approval_status): CHO_DUYET → DA_DUYET | TU_CHOI; TU_CHOI → CHO_DUYET (sửa / gửi lại). Sửa tiền (trước VAT,
//    VAT%) của khoản đã duyệt → về CHO_DUYET. Khoản chi cũ (trước OGS-403) = DA_DUYET (mặc định cột DB).
//  - Đợt chi (fin_expense_payment): Đã thanh toán = Σ đợt chưa xoá; Còn phải trả = Tổng phải trả − Đã thanh toán. Chỉ khoản DA_DUYET thêm
//    được đợt chi, không vượt số còn phải trả.
//  - Status hiển thị (tự tính, không lưu) — xét lần lượt, gặp điều kiện đầu tiên đúng thì dừng: Chờ duyệt / Từ chối → Đã thanh toán (còn
//    phải trả = 0) → Quá hạn (hạn < hôm nay, còn nợ) → Thanh toán một phần → Chưa thanh toán.
//  - Bảng ĐÚNG 12 cột (EXPENSE_TABLE_COLUMNS, Mã EXP cuối); drawer + file Excel đủ 37 cột FO sheet "04 Expense & Payment" (FO_EXPENSE_COLUMNS).
//  - Budget theo Cost Center + kỳ tháng: Thực chi = Σ Tổng phải trả của khoản đã duyệt theo Cost Center và tháng của Expense Date.

import type { ExportColumn, ExportValue } from "@/lib/finance/finance-export-model";
import { withVat } from "@/lib/finance/finance-formulas";

// ---------- OGS-432: Tổng phải trả (thuế TNCN, phí ngoại tệ) + dung sai làm tròn ----------

/**
 * Dung sai làm tròn (Giả định G2 OGS-432): cho trả vượt Còn phải trả tối đa 1 ₫ mỗi khoản chi (Còn phải trả hiện 0); cũng là dung sai khi
 * một giao dịch NH trả nhiều khoản chi (tổng đợt chi ≤ số tiền giao dịch + 1 ₫).
 */
export const PAY_TOLERANCE = 1;

/** Phần tiền của 1 khoản chi đủ để tính Tổng phải trả. pitWithheld / fxFeeAmount trống (khoản chi cũ) = 0 → ra số y như trước. */
export interface PayableParts {
  amountExVat: number;
  vatRate: number;
  /** Thuế TNCN khấu trừ (Anna chốt 01/01/2027 — Q1 = A). */
  pitWithheld?: number | null;
  /** Phí ngoại tệ (FX Fee) — tính vào chính khoản chi (Q2 = A). */
  fxFeeAmount?: number | null;
}

/** Tổng phải trả = gồm VAT − thuế TNCN khấu trừ + phí ngoại tệ. Khoản chi cũ (2 cột trống) = gồm VAT như trước. */
export function expensePayableOf(p: PayableParts): number {
  return withVat(p.amountExVat, p.vatRate) - (p.pitWithheld ?? 0) + (p.fxFeeAmount ?? 0);
}

/** Phí ngoại tệ = tổng (gồm VAT) × FX Fee % / 100, làm tròn đồng. */
export function fxFeeAmountOf(gross: number, pct: number): number {
  return Math.round((gross * pct) / 100);
}

/**
 * Sửa khoản chi (form Nhập Chi) → tính lại thuế TNCN khấu trừ + phí ngoại tệ theo số mới, để Tổng phải trả không giữ số cũ:
 *  - Thuế TNCN: chỉ khoản ĐÃ có pitWithheld (nhập từ FO) → trước VAT × PIT % mới; về 0 → null. Khoản chi nhập tay (trống) giữ trống.
 *  - Phí ngoại tệ: có FX Fee % → gồm VAT mới × %; không có % (phí lấy thẳng từ file) → giữ số cũ.
 */
export function withholdingsAfterEdit(
  old: { pitWithheld: number | null; fxFeePct: number | null; fxFeeAmount: number | null },
  next: { amountExVat: number; vatRate: number; pitRate: number },
): { pitWithheld: number | null; fxFeeAmount: number | null } {
  const pit = Math.round((next.amountExVat * next.pitRate) / 100);
  const pitWithheld = old.pitWithheld == null ? null : pit > 0 ? pit : null;
  const fxFeeAmount = old.fxFeePct != null && old.fxFeePct > 0 ? fxFeeAmountOf(withVat(next.amountExVat, next.vatRate), old.fxFeePct) : old.fxFeeAmount;
  return { pitWithheld, fxFeeAmount };
}

/** Chi phí ghi P&L của 1 khoản chi = trước VAT (gồm thuế TNCN) + phí ngoại tệ. Khoản chi cũ = trước VAT như trước. */
export function pnlExpenseAmountOf(e: { amountExVat: number; fxFeeAmount?: number | null }): number {
  return e.amountExVat + (e.fxFeeAmount ?? 0);
}

// ---------- Duyệt ----------

export const APPROVAL_STATUSES = ["CHO_DUYET", "DA_DUYET", "TU_CHOI"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** Hành động ghi vào lịch sử duyệt (fin_expense_approval_log.action). */
export const APPROVAL_ACTIONS = ["TAO", "GUI_DUYET", "DUYET", "TU_CHOI", "SUA_TIEN", "THEM_DOT_CHI", "XOA_DOT_CHI"] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

export function isApprovalStatus(v: unknown): v is ApprovalStatus {
  return typeof v === "string" && (APPROVAL_STATUSES as readonly string[]).includes(v);
}

/** Chữ Approval Status cho file FO (cột "Approval Status"). */
export const APPROVAL_STATUS_TEXT: Record<ApprovalStatus, string> = { CHO_DUYET: "Chờ duyệt", DA_DUYET: "Đã duyệt", TU_CHOI: "Từ chối" };

/** Tiền (trước VAT, VAT%) có đổi không — đổi thì khoản đã duyệt phải duyệt lại. */
export function moneyChanged(old: { amountExVat: number; vatRate: number }, next: { amountExVat: number; vatRate: number }): boolean {
  return old.amountExVat !== next.amountExVat || old.vatRate !== next.vatRate;
}

/**
 * Trạng thái duyệt sau khi Manager lưu form sửa:
 *  - Đang Từ chối → Chờ duyệt (gửi lại), ghi GUI_DUYET.
 *  - Sửa tiền → Chờ duyệt, ghi SUA_TIEN (khoản đã duyệt phải để CEO duyệt lại số mới).
 *  - Còn lại giữ nguyên, không ghi lịch sử.
 */
export function approvalAfterEdit(old: ApprovalStatus, changedMoney: boolean): { status: ApprovalStatus; action: ApprovalAction | null } {
  if (old === "TU_CHOI") return { status: "CHO_DUYET", action: "GUI_DUYET" };
  if (changedMoney) return { status: "CHO_DUYET", action: "SUA_TIEN" };
  return { status: old, action: null };
}

/** Lý do từ chối: bỏ khoảng trắng 2 đầu, trống → null (máy chủ chặn). Tối đa 1000 ký tự. */
export const REJECT_REASON_MAX = 1000;
export function cleanRejectReason(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, REJECT_REASON_MAX);
  return s ? s : null;
}

// ---------- Status hiển thị ----------

/** Thứ tự lựa chọn ô Trạng thái (đúng danh sách mục 5 của spec). */
export const EXPENSE_STATUS_VALUES = ["CHO_DUYET", "TU_CHOI", "PAID", "OVERDUE", "PARTIAL", "UNPAID"] as const;
export type ExpenseStatusCode = (typeof EXPENSE_STATUS_VALUES)[number];

/** Chữ Payment Status cho file FO (cột "Payment Status (auto)"). */
export const EXPENSE_STATUS_TEXT: Record<ExpenseStatusCode, string> = {
  CHO_DUYET: "Chờ duyệt",
  TU_CHOI: "Từ chối",
  PAID: "Đã thanh toán",
  OVERDUE: "Quá hạn",
  PARTIAL: "Thanh toán một phần",
  UNPAID: "Chưa thanh toán",
};

export function isExpenseStatusCode(v: unknown): v is ExpenseStatusCode {
  return typeof v === "string" && (EXPENSE_STATUS_VALUES as readonly string[]).includes(v);
}

export interface StatusFacts {
  approvalStatus: ApprovalStatus;
  gross: number;
  paid: number;
  /** "YYYY-MM-DD" | null. */
  dueDate: string | null;
}

/** Status của 1 khoản chi. `today` = "YYYY-MM-DD" (giờ VN). */
export function expenseStatusCode(r: StatusFacts, today: string): ExpenseStatusCode {
  if (r.approvalStatus === "CHO_DUYET") return "CHO_DUYET";
  if (r.approvalStatus === "TU_CHOI") return "TU_CHOI";
  const outstanding = r.gross - r.paid;
  if (outstanding <= 0) return "PAID";
  if (r.dueDate && r.dueDate < today) return "OVERDUE";
  if (r.paid > 0) return "PARTIAL";
  return "UNPAID";
}

export function expenseStatusMatches(code: string | null, status: ExpenseStatusCode): boolean {
  if (!code || !isExpenseStatusCode(code)) return true;
  return status === code;
}

/** Số ngày quá hạn tới `today` (cả 2 "YYYY-MM-DD"); chưa tới hạn / không có hạn / đã trả đủ → 0. */
export function daysOverdueOf(r: { dueDate: string | null; outstanding: number }, today: string): number {
  if (!r.dueDate || r.outstanding <= 0 || r.dueDate >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.dueDate}T00:00:00Z`)) / 86_400_000);
}

/** Còn phải trả (không âm). */
export function outstandingOf(r: { gross: number; paid: number }): number {
  return Math.max(0, r.gross - r.paid);
}

// ---------- Đợt chi ----------

export type PaymentProblem = "notApproved" | "amountPositive" | "overOutstanding";

/**
 * Kiểm thêm 1 đợt chi `amount` cho khoản chi (máy chủ kiểm lại trong giao dịch ghi, sau khi khoá dòng khoản chi). `gross` = Tổng phải trả
 * (expensePayableOf). OGS-432: cho vượt tối đa PAY_TOLERANCE (1 ₫) do làm tròn.
 */
export function paymentProblem(e: { approvalStatus: ApprovalStatus; gross: number; paid: number }, amount: number): PaymentProblem | null {
  if (e.approvalStatus !== "DA_DUYET") return "notApproved";
  if (!(amount > 0)) return "amountPositive";
  if (e.paid + amount > e.gross + PAY_TOLERANCE) return "overOutstanding";
  return null;
}

/**
 * OGS-432 (G1): một giao dịch NH chiều Ra được gắn nhiều đợt chi (nhiều khoản chi), miễn tổng các đợt chi đang gắn + đợt mới không vượt số
 * tiền của giao dịch + PAY_TOLERANCE. true = vượt (chặn).
 */
export function bankPaymentsOverAmount(bank: { amount: number; allocated: number }, amount: number): boolean {
  return bank.allocated + amount > bank.amount + PAY_TOLERANCE;
}

/** Nút "+ Thêm đợt chi" chỉ hiện khi khoản đã duyệt và còn phải trả > 0. */
export function canAddPayment(e: { approvalStatus: ApprovalStatus; gross: number; paid: number }): boolean {
  return e.approvalStatus === "DA_DUYET" && e.gross - e.paid > 0;
}

// ---------- Bảng 12 cột ----------

/** 12 cột của bảng Khoản chi — ĐÚNG thứ tự spec V4, Mã EXP cuối. Chữ: messages components.finance.expenseV4.col.<key>. */
export const EXPENSE_TABLE_COLUMNS = [
  "vendor",
  "description",
  "projectCc",
  "category",
  "exVat",
  "vat",
  "gross",
  "paid",
  "outstanding",
  "due",
  "status",
  "code",
] as const;
export type ExpenseTableColumn = (typeof EXPENSE_TABLE_COLUMNS)[number];

export const EXPENSE_MONEY_COLUMNS: ReadonlySet<ExpenseTableColumn> = new Set<ExpenseTableColumn>(["exVat", "vat", "gross", "paid", "outstanding"]);

/** Cột Project/Cost Center: tên dự án (khoản chi có hợp đồng gắn dự án) → Cost Center → null ("—"). */
export function projectCcLabel(r: { projectName: string | null; costCenterCode: string | null }): string | null {
  return r.projectName ?? r.costCenterCode ?? null;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase();

/** Ô tìm: tên NCC, nội dung, mã (EXP, VEN, CON, PRJ, BNK) — không phân biệt dấu, hoa / thường. */
export function expenseSearchMatches(
  q: string,
  r: {
    code: string;
    vendorName: string | null;
    vendorCode: string | null;
    description: string;
    contractCode: string | null;
    projectCode: string | null;
    projectName: string | null;
    paymentBanks: readonly string[];
  },
): boolean {
  const needle = fold(q.trim());
  if (!needle) return true;
  return [r.code, r.vendorName, r.vendorCode, r.description, r.contractCode, r.projectCode, r.projectName, ...r.paymentBanks].some(
    (v) => !!v && fold(v).includes(needle),
  );
}

// ---------- KPI ----------

export interface ExpenseKpiRow {
  approvalStatus: ApprovalStatus;
  gross: number;
  paid: number;
  status: ExpenseStatusCode;
}

export interface ExpenseKpis {
  /** Σ Tổng phải trả. */
  total: number;
  paid: number;
  outstanding: number;
  /** Σ Còn phải trả của khoản Quá hạn. */
  overdue: number;
  /** Số khoản đã duyệt được tính. */
  count: number;
}

/** 4 thẻ KPI — chỉ khoản ĐÃ DUYỆT trong các dòng của bảng (cùng kỳ + bộ lọc). */
export function expenseKpis(rows: readonly ExpenseKpiRow[]): ExpenseKpis {
  const out: ExpenseKpis = { total: 0, paid: 0, outstanding: 0, overdue: 0, count: 0 };
  for (const r of rows) {
    if (r.approvalStatus !== "DA_DUYET") continue;
    const left = outstandingOf(r);
    out.count += 1;
    out.total += r.gross;
    out.paid += r.paid;
    out.outstanding += left;
    if (r.status === "OVERDUE") out.overdue += left;
  }
  return out;
}

// ---------- Budget ----------

/** Kỳ budget "YYYY-MM" hợp lệ (2000–2100). */
export function isBudgetPeriod(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return false;
  const y = Number(v.slice(0, 4));
  return y >= 2000 && y <= 2100;
}

export interface BudgetLine {
  costCenterId: string;
  costCenterCode: string;
  costCenterName: string;
  period: string;
  /** null = chưa nhập budget. */
  budget: number | null;
  note: string | null;
  actual: number;
  /** Budget − Thực chi; chưa có budget → null. */
  remaining: number | null;
}

/**
 * Dòng khối Budget: mỗi (Cost Center, kỳ) trong `periods` có budget HOẶC có thực chi > 0. Sắp theo kỳ (mới trước) rồi mã Cost Center.
 * `actuals` = Σ Tổng phải trả của khoản đã duyệt theo Cost Center + tháng Expense Date (nơi gọi đã lọc khoản đã duyệt).
 */
export function buildBudgetLines(input: {
  periods: readonly string[];
  centers: readonly { id: string; code: string; name: string }[];
  budgets: readonly { costCenterId: string; period: string; amount: number; note: string | null }[];
  actuals: readonly { costCenterId: string; period: string; gross: number }[];
}): BudgetLine[] {
  const inPeriods = new Set(input.periods);
  const key = (cc: string, p: string) => `${cc}|${p}`;
  const budget = new Map(input.budgets.filter((b) => inPeriods.has(b.period)).map((b) => [key(b.costCenterId, b.period), b]));
  const actual = new Map<string, number>();
  for (const a of input.actuals) {
    if (!inPeriods.has(a.period)) continue;
    actual.set(key(a.costCenterId, a.period), (actual.get(key(a.costCenterId, a.period)) ?? 0) + a.gross);
  }
  const out: BudgetLine[] = [];
  for (const period of [...input.periods].sort().reverse()) {
    for (const cc of [...input.centers].sort((a, b) => a.code.localeCompare(b.code))) {
      const b = budget.get(key(cc.id, period));
      const spent = actual.get(key(cc.id, period)) ?? 0;
      if (!b && spent === 0) continue;
      out.push({
        costCenterId: cc.id,
        costCenterCode: cc.code,
        costCenterName: cc.name,
        period,
        budget: b ? b.amount : null,
        note: b?.note ?? null,
        actual: spent,
        remaining: b ? b.amount - spent : null,
      });
    }
  }
  return out;
}

/** Khối Budget của tab (máy chủ dựng — finance-v63-queries.ts loadExpenseBudget). */
export interface ExpenseBudgetView {
  lines: BudgetLine[];
  /** Kỳ (tháng) của bộ lọc — ô chọn kỳ của hộp Nhập budget. */
  periods: string[];
  costCenters: { value: string; label: string }[];
}

// ---------- 37 cột FO sheet "04 Expense & Payment" (drawer + Xuất Excel) ----------

/** Tên sheet FO (file Xuất Excel "Bảng đang xem" của Khoản chi). */
export const SHEET04_NAME = "04 Expense & Payment";

/** ĐÚNG 37 cột dòng tiêu đề số 4 của sheet FO (bỏ 2 cột Helper cuối) — tên cột giữ nguyên văn file FO. */
export const FO_EXPENSE_COLUMNS = [
  "Transaction_ID",
  "Vendor_ID",
  "Vendor / Paid for",
  "Project_ID",
  "Cost Center",
  "Account_Code (auto)",
  "Account override",
  "Expense Category",
  "Sub-category",
  "Mô tả",
  "Expense Date",
  "Accounting Period (auto)",
  "Payment Due Date",
  "Amount before VAT (gồm PIT)",
  "VAT %",
  "VAT Amount (auto)",
  "PIT %",
  "PIT Amount (auto)",
  "FX Fee %",
  "FX Fee Amount (auto)",
  "Total Payable (auto)",
  "Paid Amount",
  "Paid Date",
  "Outstanding (auto)",
  "Approval Status",
  "Payment Status (auto)",
  "P&L Line (auto)",
  "Bank match (auto)",
  "Hóa đơn",
  "Link hóa đơn",
  "Request by",
  "Ghi chú",
  "Brand/Project (cũ)",
  "Service (cũ)",
  "Category (cũ)",
  "TK nhận tiền (cũ)",
  "Nguồn dữ liệu",
] as const;
export type FoExpenseColumn = (typeof FO_EXPENSE_COLUMNS)[number];

type FoKind = "text" | "money" | "date" | "percent";

const FO_KIND: Partial<Record<FoExpenseColumn, FoKind>> = {
  "Expense Date": "date",
  "Payment Due Date": "date",
  "Paid Date": "date",
  "Amount before VAT (gồm PIT)": "money",
  "VAT Amount (auto)": "money",
  "PIT Amount (auto)": "money",
  "FX Fee Amount (auto)": "money",
  "Total Payable (auto)": "money",
  "Paid Amount": "money",
  "Outstanding (auto)": "money",
  "VAT %": "percent",
  "PIT %": "percent",
  "FX Fee %": "percent",
};

export function foExpenseKind(c: FoExpenseColumn): FoKind {
  return FO_KIND[c] ?? "text";
}

/** Dữ liệu của 1 khoản chi để dựng 37 cột FO (đã tính sẵn ở máy chủ). */
export interface FoExpenseSource {
  code: string;
  vendorCode: string | null;
  vendorName: string | null;
  projectCode: string | null;
  costCenterCode: string | null;
  accountCode: string | null;
  categoryName: string | null;
  subCategoryName: string | null;
  description: string;
  date: string;
  dueDate: string | null;
  amountExVat: number;
  vatRate: number;
  /** Gồm VAT. */
  gross: number;
  /** OGS-432: Tổng phải trả = gồm VAT − thuế TNCN khấu trừ + phí ngoại tệ (expensePayableOf). */
  payable: number;
  pitRate: number;
  pitAmount: number;
  /** OGS-432: cột nhập từ sheet 04 FO — khoản chi cũ trống. */
  accountOverride: string | null;
  fxFeePct: number | null;
  fxFeeAmount: number | null;
  dataSource: string | null;
  paid: number;
  /** Ngày đợt chi gần nhất (đã thanh toán). */
  lastPaidDate: string | null;
  approvalStatus: ApprovalStatus;
  status: ExpenseStatusCode;
  /** Chữ dòng P&L (nơi gọi dịch) — Sub-category không ghi P&L → chữ "Không lên P&L". */
  pnlLine: string | null;
  /** BNK của các đợt chi chưa xoá. */
  paymentBanks: readonly string[];
  docUrl: string | null;
  createdByName: string | null;
}

/** 37 giá trị theo FO_EXPENSE_COLUMNS. Cột DB chưa có (Hóa đơn, Ghi chú, các cột (cũ)) → null ("—"). */
export function foExpenseRecord(r: FoExpenseSource): Record<FoExpenseColumn, ExportValue> {
  return {
    Transaction_ID: r.code,
    Vendor_ID: r.vendorCode,
    "Vendor / Paid for": r.vendorName,
    Project_ID: r.projectCode,
    "Cost Center": r.costCenterCode,
    "Account_Code (auto)": r.accountCode,
    "Account override": r.accountOverride,
    "Expense Category": r.categoryName,
    "Sub-category": r.subCategoryName,
    "Mô tả": r.description || null,
    "Expense Date": r.date,
    "Accounting Period (auto)": r.date.slice(0, 7),
    "Payment Due Date": r.dueDate,
    "Amount before VAT (gồm PIT)": r.amountExVat,
    "VAT %": r.vatRate,
    "VAT Amount (auto)": r.gross - r.amountExVat,
    "PIT %": r.pitRate,
    "PIT Amount (auto)": r.pitAmount,
    "FX Fee %": r.fxFeePct,
    "FX Fee Amount (auto)": r.fxFeeAmount,
    "Total Payable (auto)": r.payable,
    "Paid Amount": r.paid,
    "Paid Date": r.paid > 0 ? r.lastPaidDate : null,
    "Outstanding (auto)": outstandingOf({ gross: r.payable, paid: r.paid }),
    "Approval Status": APPROVAL_STATUS_TEXT[r.approvalStatus],
    "Payment Status (auto)": EXPENSE_STATUS_TEXT[r.status],
    "P&L Line (auto)": r.pnlLine,
    "Bank match (auto)": r.paymentBanks.length ? r.paymentBanks.join(", ") : null,
    "Hóa đơn": null,
    "Link hóa đơn": r.docUrl,
    "Request by": r.createdByName,
    "Ghi chú": null,
    "Brand/Project (cũ)": null,
    "Service (cũ)": null,
    "Category (cũ)": null,
    "TK nhận tiền (cũ)": null,
    "Nguồn dữ liệu": r.dataSource,
  };
}

const FO_EXPORT_KIND: Record<FoKind, ExportColumn["kind"]> = { text: "text", money: "money", date: "date", percent: "percent" };

const FO_WIDTH: Partial<Record<FoExpenseColumn, number>> = {
  "Vendor / Paid for": 26,
  "Mô tả": 36,
  "Sub-category": 22,
  "Expense Category": 18,
  "Bank match (auto)": 20,
  "Link hóa đơn": 30,
  "P&L Line (auto)": 22,
  "Payment Status (auto)": 18,
};

export function foExpenseExportColumns(): ExportColumn[] {
  return FO_EXPENSE_COLUMNS.map((c) => ({ header: c, kind: FO_EXPORT_KIND[foExpenseKind(c)], width: FO_WIDTH[c] ?? (foExpenseKind(c) === "text" ? 16 : undefined) }));
}

export function foExpenseExportRow(r: FoExpenseSource): ExportValue[] {
  const rec = foExpenseRecord(r);
  return FO_EXPENSE_COLUMNS.map((c) => rec[c]);
}

// ---------- Drawer ----------

/** 1 đợt chi trong drawer. */
export interface PaymentItem {
  id: string;
  amount: number;
  /** "YYYY-MM-DD". */
  paidDate: string;
  note: string | null;
  bankId: string | null;
  bankCode: string | null;
  /** Mã dòng khớp (MAT) đi theo đợt chi. */
  matchCode: string | null;
  createdByName: string | null;
  /** ISO. */
  createdAt: string;
}

/** 1 dòng lịch sử duyệt. */
export interface ApprovalLogItem {
  id: string;
  action: string;
  byName: string | null;
  /** ISO. */
  at: string;
  note: string | null;
}

export interface ExpenseDrawerData<TExpense = unknown> {
  expense: TExpense;
  payments: PaymentItem[];
  logs: ApprovalLogItem[];
  /** Người xem: thêm / xoá đợt chi (finance.manage), duyệt / từ chối (CEO), sửa / gửi lại (finance.manage). */
  can: { pay: boolean; approve: boolean; edit: boolean };
}
