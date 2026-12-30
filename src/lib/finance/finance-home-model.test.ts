import { test } from "node:test";
import assert from "node:assert/strict";
import { bankBalanceAt, payableOf, receivableOf } from "@/lib/finance/finance-dashboard-model";
import {
  DUE_SOON_DAYS,
  FINANCE_HOME_ACTIONS,
  FINANCE_HOME_LIST_LIMIT,
  bankBalanceByAccount,
  canOpenFinanceHome,
  dueSoonRange,
  financeHomeApiDto,
  invoiceHref,
  payableTotal,
  pickAttentionInvoices,
  pickDueTasks,
  receivableTotal,
  recurringRunsInMonth,
  type FinanceHomeAccessFacts,
  type FinanceHomeView,
  type InvoiceFact,
  type RecurringTemplateFact,
  type TaskFact,
} from "@/lib/finance/finance-home-model";
import { parseFinanceLocation } from "@/lib/finance/finance-catalog";
import { unpaidExpenseWhere } from "@/lib/finance/finance-scope";

// OGS-197 Trang chủ Finance (W34) — luật thuần: quyền vào trang (AC1), 3 công thức tiền (AC2), 3 nút (AC5), 3 thẻ danh sách.

const facts = (roleKeys: string[], extra: Partial<FinanceHomeAccessFacts> = {}): FinanceHomeAccessFacts => ({
  isAdmin: false,
  isSystem: false,
  roleKeys,
  canViewFinance: true,
  ...extra,
});

// ---------- AC1: quyền ----------

test("AC1: v63_ceo vào được Trang chủ Finance", () => {
  assert.equal(canOpenFinanceHome(facts(["v63_ceo"])), true);
});

test("AC1: HR cũ bị chặn dù có quyền Xem Finance (finance.view)", () => {
  assert.equal(canOpenFinanceHome(facts(["hr"], { canViewFinance: true })), false);
  assert.equal(canOpenFinanceHome(facts(["hr_admin"], { canViewFinance: true })), false);
});

test("AC1: CEO V6.3, Tài chính V6.3 (cả vai gộp), Admin vào được; Staff, Manager, People, Sales & Operation bị chặn", () => {
  for (const role of ["v63_ceo", "v63_fin", "v63_finppl"]) assert.equal(canOpenFinanceHome(facts([role])), true, role);
  assert.equal(canOpenFinanceHome(facts([], { isAdmin: true })), true, "Admin");
  for (const role of ["v63_staff", "v63_mgr", "v63_ppl", "v63_salesops", "hr", "member", "operation"]) {
    assert.equal(canOpenFinanceHome(facts([role])), false, role);
  }
  assert.equal(canOpenFinanceHome(facts([])), false, "chưa có vai trò");
  // OGS-226 (bỏ vai cũ): CEO cũ / Kế toán cũ không kèm vai V6.3 không còn được nhận theo tên vai.
  for (const role of ["ceo", "accountant"]) assert.equal(canOpenFinanceHome(facts([role])), false, role);
  assert.equal(canOpenFinanceHome(facts(["accountant", "v63_fin"])), true);
});

test("AC1: bot không bao giờ vào; bị thu riêng quyền Xem Finance thì không vào", () => {
  assert.equal(canOpenFinanceHome(facts(["v63_ceo"], { isSystem: true })), false);
  assert.equal(canOpenFinanceHome(facts([], { isAdmin: true, isSystem: true })), false);
  assert.equal(canOpenFinanceHome(facts(["v63_fin"], { canViewFinance: false })), false);
});

// ---------- AC2: công thức ----------

test("AC2 Phải thu: gồm VAT − đã thu, ca thu một phần, thu thừa tính 0 (không trừ vào hóa đơn khác)", () => {
  const rows = [
    { amountExVat: 100_000_000, vatRate: 10, received: 0 }, // còn 110.000.000
    { amountExVat: 50_000_000, vatRate: 8, received: 20_000_000 }, // thu một phần: 54.000.000 − 20.000.000 = 34.000.000
    { amountExVat: 10_000_000, vatRate: 10, received: 11_000_000 }, // thu đủ → 0
    { amountExVat: 10_000_000, vatRate: 10, received: 15_000_000 }, // thu thừa → 0, không âm
  ];
  assert.equal(receivableTotal(rows), 144_000_000);
  assert.equal(receivableTotal([]), 0);
});

test("AC2 Phải thu / Phải trả: cùng hàm với thẻ Dashboard /finance (OGS-201) — số trên ô = số trên tab", () => {
  assert.equal(receivableTotal, receivableOf);
  assert.equal(payableTotal, payableOf);
});

test("AC2 Phải trả: Σ gồm VAT của khoản chi chưa trả (khoản đã trả không có trong đầu vào — DB lọc)", () => {
  const unpaid = [
    { amountExVat: 20_000_000, vatRate: 10 },
    { amountExVat: 5_000_000, vatRate: 0 },
  ];
  assert.equal(payableTotal(unpaid), 27_000_000);
  assert.equal(payableTotal([]), 0);
});

// Chạy thử điều kiện Prisma của Phải trả (unpaidExpenseWhere — dùng chung Dashboard) trên dữ liệu giả, đủ các phép điều kiện đó dùng.
type Row = Record<string, unknown>;
type Cond = Record<string, unknown>;
const cmp = (v: unknown) => (v instanceof Date ? v.getTime() : v);
function matches(row: Row, where: Cond): boolean {
  return Object.entries(where).every(([key, c]) => {
    if (key === "OR") return (c as Cond[]).some((w) => matches(row, w));
    if (key === "AND") return (c as Cond[]).every((w) => matches(row, w));
    const v = row[key];
    if (c === null) return v === null || v === undefined;
    if (c instanceof Date || typeof c !== "object") return cmp(v) === cmp(c);
    return Object.entries(c as Cond).every(([op, x]) => {
      if (op === "is") return v != null && matches(v as Row, x as Cond);
      if (op === "lte") return v != null && (cmp(v) as number) <= (cmp(x) as number);
      if (op === "gt") return v != null && (cmp(v) as number) > (cmp(x) as number);
      if (op === "not") return cmp(v) !== cmp(x);
      throw new Error(`chưa hỗ trợ phép ${op}`);
    });
  });
}

test("AC2 Phải trả: khoản chi đã nối giao dịch Ra (ngày ≤ mốc tính) thì không tính; chưa nối / nối giao dịch Vào / Ra sau mốc thì còn tính", () => {
  const asOf = "2026-12-31";
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const expenses: Row[] = [
    { id: "chua-noi", date: day("2026-12-05"), amountExVat: 10_000_000, vatRate: 10, bankTransactionId: null, bankTransaction: null },
    { id: "da-tra-ra", date: day("2026-12-06"), amountExVat: 50_000_000, vatRate: 10, bankTransactionId: "b1", bankTransaction: { direction: "OUT", date: day("2026-12-20") } },
    { id: "noi-vao", date: day("2026-12-07"), amountExVat: 2_000_000, vatRate: 0, bankTransactionId: "b2", bankTransaction: { direction: "IN", date: day("2026-12-08") } },
    { id: "ra-sau-moc", date: day("2026-12-08"), amountExVat: 3_000_000, vatRate: 0, bankTransactionId: "b3", bankTransaction: { direction: "OUT", date: day("2027-01-02") } },
    { id: "chi-sau-moc", date: day("2027-01-03"), amountExVat: 9_000_000, vatRate: 0, bankTransactionId: null, bankTransaction: null },
  ];
  const kept = expenses.filter((e) => matches(e, unpaidExpenseWhere(asOf) as Cond));
  assert.deepEqual(kept.map((e) => e.id), ["chua-noi", "noi-vao", "ra-sau-moc"]);
  const total = payableTotal(kept.map((e) => ({ amountExVat: e.amountExVat as number, vatRate: e.vatRate as number })));
  assert.equal(total, 11_000_000 + 2_000_000 + 3_000_000);
});

test("AC2 Số dư: nhiều tài khoản — từng tài khoản + tổng; tổng = thẻ Số dư của Dashboard", () => {
  const rows = [
    { account: "VCB 0011", direction: "IN", amount: 300_000_000 },
    { account: "VCB 0011", direction: "OUT", amount: 120_000_000 },
    { account: "TCB 9988", direction: "IN", amount: 50_000_000 },
    { account: " TCB 9988 ", direction: "OUT", amount: 10_000_000 },
    { account: null, direction: "IN", amount: 5_000_000 },
    { account: "", direction: "OUT", amount: 1_000_000 },
  ];
  const b = bankBalanceByAccount(rows);
  assert.equal(b.hasStatement, true);
  assert.deepEqual(b.accounts, [
    { account: "TCB 9988", balance: 40_000_000 },
    { account: "VCB 0011", balance: 180_000_000 },
    { account: null, balance: 4_000_000 },
  ]);
  assert.equal(b.total, 224_000_000);
  assert.equal(b.total, bankBalanceAt(rows.map((r) => ({ date: "2026-12-01", direction: r.direction, amount: r.amount })), "2026-12-31"));
});

test("AC2 Số dư: chưa có tài khoản / sao kê → 0 ₫ và cờ Chưa có sao kê", () => {
  assert.deepEqual(bankBalanceByAccount([]), { total: 0, accounts: [], hasStatement: false });
});

// ---------- AC5: 3 nút ----------

test("AC5: 3 nút đúng thứ tự, mở đúng tab Hóa đơn, Khoản chi, Giao dịch NH", () => {
  assert.deepEqual(
    FINANCE_HOME_ACTIONS.map((a) => a.key),
    ["addIncome", "addExpense", "reconcile"],
  );
  const loc = (href: string) => {
    const q = new URL(href, "https://x").searchParams;
    return parseFinanceLocation(q.get("tab"), q.get("sub"));
  };
  assert.deepEqual(loc(FINANCE_HOME_ACTIONS[0].href), { tab: "revenue", sub: "invoices" });
  assert.deepEqual(loc(FINANCE_HOME_ACTIONS[1].href), { tab: "expense", sub: "expenses" });
  // OGS-404: ?tab=bank mở tab Ngân hàng & Đối soát, sub-tab Giao dịch.
  assert.deepEqual(loc(FINANCE_HOME_ACTIONS[2].href), { tab: "bank", sub: "transactions" });
  for (const a of FINANCE_HOME_ACTIONS) assert.match(a.href, /^\/finance\?/);
});

// ---------- Việc sắp đến hạn ----------

const task = (id: string, deadline: string | null, status = "TODO"): TaskFact => ({ id, code: `FIN-${id}`, title: `Việc ${id}`, deadline, status, href: `/w/${id}` });

test("Việc sắp đến hạn: hôm nay → hết ngày thứ 7 sau hôm nay, hạn gần nhất trên, tối đa 5 dòng", () => {
  const today = "2026-12-28";
  assert.deepEqual(dueSoonRange(today), { from: "2026-12-28", to: "2027-01-04" });
  assert.equal(DUE_SOON_DAYS, 7);
  const rows = pickDueTasks(
    [
      task("a", "2026-12-27"), // quá hạn → không vào
      task("b", "2027-01-04"), // ngày thứ 7 → vào
      task("c", "2027-01-05"), // ngày thứ 8 → không
      task("d", "2026-12-28"),
      task("e", "2026-12-30", "DONE"), // đã xong → không
      task("f", null),
      task("g", "2026-12-29", "IN_REVIEW"),
      task("h", "2026-12-31"),
      task("i", "2027-01-01"),
      task("j", "2027-01-02", "CANCELLED"),
      task("k", "2027-01-03"),
    ],
    today,
  );
  assert.deepEqual(
    rows.map((r) => r.id),
    ["d", "g", "h", "i", "k"],
  );
  assert.equal(rows.length, FINANCE_HOME_LIST_LIMIT);
});

// ---------- Công nợ cần chú ý ----------

const inv = (id: string, dueDate: string | null, amountExVat: number, received: number, extra: Partial<InvoiceFact> = {}): InvoiceFact => ({
  id,
  code: `INV-2026-${id}`,
  invoiceNo: null,
  customerName: `Khách ${id}`,
  dueDate,
  amountExVat,
  vatRate: 10,
  received,
  ...extra,
});

test("Công nợ cần chú ý: còn thiếu và quá hạn / tới hạn trong 7 ngày; số còn thiếu lớn nhất trên; nhãn Quá hạn / Sắp đến hạn / Thu một phần", () => {
  const today = "2026-12-23";
  const rows = pickAttentionInvoices(
    [
      inv("001", "2026-12-01", 10_000_000, 0), // quá hạn, còn 11.000.000
      inv("002", "2026-12-30", 100_000_000, 50_000_000), // ngày thứ 7, thu một phần, còn 60.000.000
      inv("003", "2026-12-31", 500_000_000, 0), // ngày thứ 8 → không
      inv("004", "2026-12-20", 30_000_000, 33_000_000), // thu đủ → không
      inv("005", null, 40_000_000, 0), // chưa có hạn → không
      inv("006", "2026-12-23", 20_000_000, 0), // hạn hôm nay → Sắp đến hạn, còn 22.000.000
      inv("007", "2026-11-15", 20_000_000, 1_000_000), // quá hạn + thu một phần, còn 21.000.000
    ],
    today,
  );
  assert.deepEqual(
    rows.map((r) => [r.code, r.outstanding, r.overdue, r.partial]),
    [
      ["INV-2026-002", 60_000_000, false, true],
      ["INV-2026-006", 22_000_000, false, false],
      ["INV-2026-007", 21_000_000, true, true],
      ["INV-2026-001", 11_000_000, true, false],
    ],
  );
  assert.equal(rows[0].href, invoiceHref("002"));
  assert.equal(rows[0].customerName, "Khách 002");
});

test("Công nợ cần chú ý: tối đa 5 dòng; tổng các dòng ≤ Phải thu", () => {
  const all = Array.from({ length: 8 }, (_, i) => inv(String(i), "2026-12-01", (i + 1) * 1_000_000, 0));
  const rows = pickAttentionInvoices(all, "2026-12-23");
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["7", "6", "5", "4", "3"],
  );
  assert.ok(rows.reduce((s, r) => s + r.outstanding, 0) <= receivableTotal(all));
});

// ---------- Lịch định kỳ tháng này ----------

const tpl = (id: string, name: string, cycle: RecurringTemplateFact["cycle"], dueMonthOffset: number | null, dueDay: number | null): RecurringTemplateFact => ({
  id,
  name,
  cycle,
  dueMonthOffset,
  dueDay,
  href: null,
});

test("Lịch định kỳ: lần chạy có hạn trong tháng hiện tại, xếp theo ngày; Khi cần không có lịch", () => {
  const templates = [
    tpl("t1", "Đối soát ngân hàng", "MONTH", 1, 5), // kỳ 2026-11 → 05/12
    tpl("t2", "Xuất hóa đơn", "MONTH", 0, null), // kỳ 2026-12 → 31/12
    tpl("t3", "Thuế GTGT", "QUARTER", 1, null), // kỳ Q3 → 31/10 (không phải tháng 12)
    tpl("t4", "Thuế TNDN", "YEAR", 3, 31), // kỳ 2025 → 31/03/2026 (không)
    tpl("t5", "Công nợ phải thu", "MONTH", 1, 10),
    tpl("t6", "Khi cần", "ON_DEMAND", null, null),
  ];
  const runs = recurringRunsInMonth(templates, "2026-12");
  assert.deepEqual(
    runs.map((r) => [r.name, r.periodKey, r.dueDate]),
    [
      ["Đối soát ngân hàng", "2026-11", "2026-12-05"],
      ["Công nợ phải thu", "2026-11", "2026-12-10"],
      ["Xuất hóa đơn", "2026-12", "2026-12-31"],
    ],
  );
});

test("Lịch định kỳ: Quý → tháng đầu quý sau; Năm → tháng N năm sau", () => {
  const templates = [tpl("q", "Thuế GTGT", "QUARTER", 1, null), tpl("y", "Thuế TNDN", "YEAR", 3, 31)];
  assert.deepEqual(
    recurringRunsInMonth(templates, "2027-01").map((r) => [r.periodKey, r.dueDate]),
    [["2026-Q4", "2027-01-31"]],
  );
  assert.deepEqual(
    recurringRunsInMonth(templates, "2027-03").map((r) => [r.periodKey, r.dueDate]),
    [["2026", "2027-03-31"]],
  );
  assert.deepEqual(recurringRunsInMonth(templates, "2027-02"), []);
});

// ---------- API ----------

test("API: dữ liệu dựng lại từng trường; phần lỗi chỉ ghi status error", () => {
  const view: FinanceHomeView = {
    today: "2026-12-23",
    asOf: "2026-12-31",
    receivable: { status: "ok", data: 120_000_000 },
    payable: { status: "error" },
    bank: { status: "ok", data: { total: 0, accounts: [], hasStatement: false } },
    openTasks: { status: "ok", data: 3 },
    dueTasks: { status: "ok", data: [] },
    attention: { status: "ok", data: [] },
    recurring: { status: "error" },
  };
  const dto = financeHomeApiDto(view);
  assert.deepEqual(dto.receivable, { status: "ok", data: { amount: 120_000_000 } });
  assert.deepEqual(dto.payable, { status: "error" });
  assert.deepEqual(dto.bank_balance, { status: "ok", data: { total: 0, has_statement: false, accounts: [] } });
  assert.deepEqual(dto.open_tasks, { status: "ok", data: { count: 3 } });
  assert.deepEqual(dto.recurring, { status: "error" });
  assert.deepEqual(
    dto.actions.map((a) => a.key),
    ["addIncome", "addExpense", "reconcile"],
  );
});
