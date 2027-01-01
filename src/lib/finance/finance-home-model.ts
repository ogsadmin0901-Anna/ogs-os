import { addDays, type Ymd } from "@/lib/calendar-time";
import { monthOfYmd } from "@/lib/finance/finance-filter-model";
import { outstandingOf, payableOf, receivableOf } from "@/lib/finance/finance-dashboard-model";
import { dueDateOf, periodKeyOf, type HrFinCycleValue } from "@/lib/hr-fin/hr-fin-model";
import { CLOSED_STATUSES } from "@/lib/work-item-status";
import { v63RoleKeysWith } from "@/lib/rbac/v63-model";

// Trang chủ Finance (W34 — OGS-197). Luật THUẦN (không db), test: finance-home-model.test.ts. Đọc DB: finance-home.ts.
//  - Ai vào được (trang /overview/finance + GET /api/v1/finance-home): vai V6.3 CEO / Tài chính (gồm vai gộp Tài chính & Nhân sự) hoặc
//    Admin, và còn quyền Xem Finance. HR cũ (có finance.view — OGS-87), Staff, Manager, People, bot → 403. OGS-226 (bỏ vai cũ): CEO cũ
//    ("ceo") và Kế toán ("accountant") không còn được nhận theo tên vai — người giữ vai cũ được quy đổi sang vai V6.3.
//  - Công thức (Anna chốt 21/12): DÙNG LẠI hàm của tab Dashboard /finance (OGS-201) để số trên ô = số trên thẻ Dashboard (AC2).
//      Phải thu  = receivableTotal (= receivableOf của Dashboard): Σ phần còn thiếu > 0 (gồm VAT − đã về OGS) của hóa đơn tính vào AR.
//      Phải trả  = payableTotal (= payableOf của Dashboard): Σ tiền gồm VAT của khoản chi chưa trả (chưa nối giao dịch NH chiều Ra).
//      Số dư NH  = bankBalanceByAccount: theo từng tài khoản. Bảng giao dịch NH CHƯA có cột số dư cuối → tạm tính Vào − Ra theo tài
//                  khoản (tổng = thẻ Số dư của Dashboard) — PO chốt v3 (23/12). Khi OGS-202 thêm số dư sao kê thì đổi sang
//                  công thức Anna chốt (số dư cuối của dòng sao kê mới nhất), chỉ sửa hàm này.
//      Mốc tính cả 3 số = cuối tháng hiện tại theo giờ VN (= ngày "Đến" mặc định của Dashboard).
//  - Mỗi thẻ danh sách tối đa FINANCE_HOME_LIST_LIMIT dòng; "sắp đến hạn" = từ hôm nay tới hết ngày thứ DUE_SOON_DAYS sau hôm nay (giờ VN).

/** Số dòng tối đa của mỗi thẻ danh sách. */
export const FINANCE_HOME_LIST_LIMIT = 5;
/** "Sắp đến hạn" = trong 7 ngày tới (cả việc lẫn công nợ). */
export const DUE_SOON_DAYS = 7;

// ---------- Quyền vào trang ----------

/** Key vai trò (bảng role) được vào Trang chủ Finance — ngoài Admin. */
export const FINANCE_HOME_ROLE_KEYS: readonly string[] = [...v63RoleKeysWith("ceo"), ...v63RoleKeysWith("fin")];

export interface FinanceHomeAccessFacts {
  /** Admin hệ thống (enum ADMIN hoặc role isAdmin). */
  isAdmin: boolean;
  /** Tài khoản hệ thống (bot). */
  isSystem: boolean;
  /** Key các role được gán (gồm role v63_* của vai trò V6.3). */
  roleKeys: readonly string[];
  /** Còn quyền Xem Finance (finance.view / finance.manage) — bị thu riêng thì không vào được, như tab /finance. */
  canViewFinance: boolean;
}

/**
 * Mở được Trang chủ Finance không (spec mục 8). Luật theo VAI, không theo riêng quyền finance.view (HR cũ cũng có khoá này). Bot không bao
 * giờ được. Phải có thêm quyền Xem Finance (cùng luật đường dẫn /overview/finance).
 */
export function canOpenFinanceHome(f: FinanceHomeAccessFacts): boolean {
  if (f.isSystem) return false;
  const byRole = f.isAdmin || f.roleKeys.some((k) => FINANCE_HOME_ROLE_KEYS.includes(k));
  return byRole && f.canViewFinance;
}

// ---------- 3 nút nhanh ----------

export type FinanceHomeActionKey = "addIncome" | "addExpense" | "reconcile";

/**
 * Đường dẫn 3 nút — KHAI DUY NHẤT ở đây. Tạm mở tab có sẵn của /finance (Anna 21/12): + Nhập Thu → Hóa đơn, + Nhập Chi → Khoản chi,
 * Đối soát ngân hàng → Giao dịch NH. OGS-203: + Nhập Thu / + Nhập Chi thêm ?new=1 → form Nhập Thu / Nhập Chi mở sẵn (chỉ người có
 * finance.manage; CEO chỉ thấy bảng). Khi OGS-202 (tab Đối soát) xong chỉ đổi link Đối soát ở đây.
 */
export const FINANCE_HOME_ACTIONS: readonly { key: FinanceHomeActionKey; href: string }[] = [
  { key: "addIncome", href: "/finance?tab=revenue&sub=invoices&new=1" },
  { key: "addExpense", href: "/finance?tab=expense&sub=expenses&new=1" },
  { key: "reconcile", href: "/finance?tab=bank" },
];

/** Link "Xem tất cả" của thẻ: Việc sắp đến hạn → tab Tasks; Công nợ cần chú ý → tab Hóa đơn. */
export const FINANCE_HOME_LINKS = {
  tasks: "/finance?tab=tasks",
  invoices: "/finance?tab=revenue&sub=invoices",
} as const;

/** Mở 1 hóa đơn (chi tiết hóa đơn của tab Hóa đơn). */
export function invoiceHref(id: string): string {
  return `/finance/invoices/${encodeURIComponent(id)}`;
}

// ---------- 3 công thức tiền (số nguyên ₫) ----------

/** Hóa đơn tính vào Phải thu: tiền trước VAT, % VAT, đã về OGS (cộng sẵn ở DB). */
export interface ReceivableFact {
  amountExVat: number;
  vatRate: number;
  received: number;
}

/** Khoản chi đã duyệt tới ngày xem (DB đã lọc như thẻ Phải trả của Dashboard) + Đã thanh toán tới ngày đó (OGS-403). */
export interface PayableFact {
  amountExVat: number;
  vatRate: number;
  /** OGS-432: thuế TNCN khấu trừ / phí ngoại tệ — trống (khoản chi cũ) = 0. */
  pitWithheld?: number | null;
  fxFeeAmount?: number | null;
  paid?: number;
}

/**
 * Phải thu = Σ phần còn thiếu của từng hóa đơn (gồm VAT − đã về OGS), chỉ cộng phần > 0 — hóa đơn thu thừa tính 0, không trừ vào hóa đơn
 * khác. Cùng hàm với thẻ Phải thu của Dashboard (OGS-201) — không viết hàm thứ hai.
 */
export const receivableTotal: (rows: readonly ReceivableFact[]) => number = receivableOf;

/** Phải trả = Σ Còn phải trả (gồm VAT − đã thanh toán) của khoản chi đã duyệt. Cùng hàm với thẻ Phải trả của Dashboard (OGS-201, OGS-403). */
export const payableTotal: (rows: readonly PayableFact[]) => number = payableOf;

/** Tổng tiền giao dịch NH theo (tài khoản, chiều) — DB cộng sẵn. */
export interface BankFact {
  /** Tài khoản ghi trên giao dịch; null = chưa ghi tài khoản. */
  account: string | null;
  direction: string;
  amount: number;
}

export interface BankAccountBalance {
  account: string | null;
  balance: number;
}

export interface BankBalance {
  /** Tổng các tài khoản. */
  total: number;
  /** Số của từng tài khoản (xếp theo tên, "chưa ghi tài khoản" cuối). */
  accounts: BankAccountBalance[];
  /** false = chưa có tài khoản / giao dịch nào → ô hiện 0 ₫ + "Chưa có sao kê". */
  hasStatement: boolean;
}

const accountKey = (a: string | null) => (a ?? "").trim();

/**
 * Số dư ngân hàng theo từng tài khoản. TẠM TÍNH = Σ Vào − Σ Ra của tài khoản đó (bảng giao dịch NH chưa có cột số dư cuối — PO chốt v3;
 * OGS-202 có số dư sao kê thì đổi sang "số dư cuối của dòng sao kê mới nhất" ngay tại đây);
 * tổng = thẻ Số dư của Dashboard. Tên tài khoản so sánh sau khi bỏ khoảng trắng 2 đầu; trống = "chưa ghi tài khoản".
 */
export function bankBalanceByAccount(rows: readonly BankFact[]): BankBalance {
  const byAccount = new Map<string, number>();
  for (const r of rows) {
    const sign = r.direction === "IN" ? 1 : r.direction === "OUT" ? -1 : 0;
    if (sign === 0) continue;
    const key = accountKey(r.account);
    byAccount.set(key, (byAccount.get(key) ?? 0) + sign * r.amount);
  }
  const accounts = [...byAccount.entries()]
    .map(([key, balance]) => ({ account: key || null, balance }))
    .sort((a, b) => (a.account === null ? 1 : b.account === null ? -1 : a.account.localeCompare(b.account, "vi")));
  return { total: accounts.reduce((s, a) => s + a.balance, 0), accounts, hasStatement: accounts.length > 0 };
}

// ---------- Thẻ Việc sắp đến hạn ----------

export interface FinanceHomeTask {
  id: string;
  /** Mã việc (vd FIN-12); null = chưa có mã. */
  code: string | null;
  title: string;
  /** Hạn "YYYY-MM-DD". */
  deadline: Ymd;
  status: string;
  /** null = việc không thuộc space (không mở được). */
  href: string | null;
}

export interface TaskFact {
  id: string;
  code: string | null;
  title: string;
  deadline: Ymd | null;
  status: string;
  href: string | null;
}

const CLOSED = new Set<string>(CLOSED_STATUSES);

/** Khoảng "sắp đến hạn": hôm nay → hết ngày thứ 7 sau hôm nay (gồm 2 đầu). */
export function dueSoonRange(today: Ymd): { from: Ymd; to: Ymd } {
  return { from: today, to: addDays(today, DUE_SOON_DAYS) };
}

/** Việc mở (chưa xong) có hạn trong khoảng sắp đến hạn; hạn gần nhất trên; tối đa `limit`. Việc quá hạn / chưa có hạn không vào. */
export function pickDueTasks(tasks: readonly TaskFact[], today: Ymd, limit = FINANCE_HOME_LIST_LIMIT): FinanceHomeTask[] {
  const { from, to } = dueSoonRange(today);
  return tasks
    .filter((t): t is TaskFact & { deadline: Ymd } => !CLOSED.has(t.status) && t.deadline !== null && t.deadline >= from && t.deadline <= to)
    .map((t) => ({ id: t.id, code: t.code, title: t.title, deadline: t.deadline, status: t.status, href: t.href }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title, "vi") || a.id.localeCompare(b.id))
    .slice(0, limit);
}

// ---------- Thẻ Công nợ cần chú ý ----------

export interface InvoiceFact extends ReceivableFact {
  id: string;
  code: string;
  /** Số hóa đơn (do Finance nhập); null = chưa có. */
  invoiceNo: string | null;
  customerName: string | null;
  /** Hạn thanh toán "YYYY-MM-DD"; null = chưa có hạn (không vào thẻ). */
  dueDate: Ymd | null;
}

export interface AttentionInvoice {
  id: string;
  code: string;
  invoiceNo: string | null;
  customerName: string | null;
  dueDate: Ymd;
  /** Còn thiếu (gồm VAT, > 0). */
  outstanding: number;
  /** Nhãn "Quá hạn" (hạn < hôm nay) — ngược lại "Sắp đến hạn". */
  overdue: boolean;
  /** Nhãn thêm "Thu một phần" (đã về OGS > 0). */
  partial: boolean;
  href: string;
}

/**
 * Hóa đơn còn thiếu tiền và đã quá hạn hoặc tới hạn trong 7 ngày tới. Số còn thiếu lớn nhất trên (bằng nhau → hạn sớm hơn trên);
 * tối đa `limit`. Tập hóa đơn = tập của ô Phải thu, nên tổng các dòng ≤ Phải thu.
 */
export function pickAttentionInvoices(rows: readonly InvoiceFact[], today: Ymd, limit = FINANCE_HOME_LIST_LIMIT): AttentionInvoice[] {
  const until = dueSoonRange(today).to;
  return rows
    .map((r) => ({ r, outstanding: outstandingOf(r) }))
    .filter((x): x is { r: InvoiceFact & { dueDate: Ymd }; outstanding: number } => x.outstanding > 0 && x.r.dueDate !== null && x.r.dueDate <= until)
    .map(({ r, outstanding }) => ({
      id: r.id,
      code: r.code,
      invoiceNo: r.invoiceNo,
      customerName: r.customerName,
      dueDate: r.dueDate,
      outstanding,
      overdue: r.dueDate < today,
      partial: r.received > 0,
      href: invoiceHref(r.id),
    }))
    .sort((a, b) => b.outstanding - a.outstanding || a.dueDate.localeCompare(b.dueDate) || a.code.localeCompare(b.code))
    .slice(0, limit);
}

// ---------- Thẻ Lịch định kỳ tháng này ----------

export interface RecurringTemplateFact {
  id: string;
  name: string;
  cycle: HrFinCycleValue;
  dueMonthOffset: number | null;
  dueDay: number | null;
  /** Link mở danh sách mẫu (Cài đặt → Việc định kỳ của space). */
  href: string | null;
}

export interface RecurringRun {
  templateId: string;
  name: string;
  /** Kỳ của lần chạy ("2026-11", "2026-Q3", "2026"). */
  periodKey: string;
  /** Hạn "YYYY-MM-DD" — nằm trong tháng đang xem. */
  dueDate: Ymd;
  href: string | null;
}

/** Các kỳ có thể có hạn rơi vào tháng `month` (offset tối đa 12 tháng sau kỳ). */
function candidatePeriods(cycle: Exclude<HrFinCycleValue, "ON_DEMAND">, month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const out = new Set<string>();
  for (let back = 0; back <= 15; back++) {
    const idx = y * 12 + (m - 1) - back;
    const ymd = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
    out.add(periodKeyOf(cycle, ymd));
  }
  return [...out];
}

/**
 * Các lần chạy trong tháng `month` ("YYYY-MM", giờ VN) của mẫu việc định kỳ: lần chạy = kỳ có hạn (dueDateOf) rơi vào tháng đó. Mẫu "Khi
 * cần" không có lịch. Xếp theo ngày (cùng ngày → theo tên).
 */
export function recurringRunsInMonth(templates: readonly RecurringTemplateFact[], month: string): RecurringRun[] {
  const runs: RecurringRun[] = [];
  for (const t of templates) {
    if (t.cycle === "ON_DEMAND") continue;
    for (const periodKey of candidatePeriods(t.cycle, month)) {
      const due = dueDateOf({ cycle: t.cycle, dueMonthOffset: t.dueMonthOffset, dueDay: t.dueDay }, periodKey);
      if (due && monthOfYmd(due) === month) runs.push({ templateId: t.id, name: t.name, periodKey, dueDate: due, href: t.href });
    }
  }
  return runs.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name, "vi") || a.templateId.localeCompare(b.templateId));
}

// ---------- Kết quả từng phần + API ----------

/** Kết quả 1 ô / thẻ: lỗi của phần này không làm hỏng phần khác. */
export type FinanceHomeSection<T> = { status: "ok"; data: T } | { status: "error" };

export interface FinanceHomeView {
  /** Hôm nay (giờ VN). */
  today: Ymd;
  /** Ngày tính Phải thu / Phải trả / Số dư = ngày Đến mặc định của tab Dashboard (cuối tháng hiện tại) — để số khớp Dashboard. */
  asOf: Ymd;
  receivable: FinanceHomeSection<number>;
  payable: FinanceHomeSection<number>;
  bank: FinanceHomeSection<BankBalance>;
  openTasks: FinanceHomeSection<number>;
  dueTasks: FinanceHomeSection<FinanceHomeTask[]>;
  attention: FinanceHomeSection<AttentionInvoice[]>;
  recurring: FinanceHomeSection<RecurringRun[]>;
}

function dtoSection<T, U>(s: FinanceHomeSection<T>, map: (data: T) => U): FinanceHomeSection<U> {
  return s.status === "ok" ? { status: "ok", data: map(s.data) } : { status: "error" };
}

/** Dữ liệu trả qua GET /api/v1/finance-home — dựng lại từng trường (snake_case), không trả bản ghi DB. */
export function financeHomeApiDto(v: FinanceHomeView) {
  return {
    today: v.today,
    as_of: v.asOf,
    actions: FINANCE_HOME_ACTIONS.map((a) => ({ key: a.key, href: a.href })),
    receivable: dtoSection(v.receivable, (amount) => ({ amount })),
    payable: dtoSection(v.payable, (amount) => ({ amount })),
    bank_balance: dtoSection(v.bank, (b) => ({
      total: b.total,
      has_statement: b.hasStatement,
      accounts: b.accounts.map((a) => ({ account: a.account, balance: a.balance })),
    })),
    open_tasks: dtoSection(v.openTasks, (count) => ({ count })),
    due_tasks: dtoSection(v.dueTasks, (rows) =>
      rows.map((t) => ({ id: t.id, code: t.code, title: t.title, deadline: t.deadline, status: t.status, href: t.href })),
    ),
    attention_invoices: dtoSection(v.attention, (rows) =>
      rows.map((r) => ({
        id: r.id,
        code: r.code,
        invoice_no: r.invoiceNo,
        customer_name: r.customerName,
        due_date: r.dueDate,
        outstanding: r.outstanding,
        overdue: r.overdue,
        partial: r.partial,
        href: r.href,
      })),
    ),
    recurring: dtoSection(v.recurring, (rows) =>
      rows.map((r) => ({ template_id: r.templateId, name: r.name, period_key: r.periodKey, due_date: r.dueDate, href: r.href })),
    ),
  };
}
