// node:test — chạy: node --import tsx --test src/lib/ceo/ceo-cash-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildAging, type AgingInput } from "@/lib/finance/finance-formulas";
import { buildOpsSummary, opsPeriodOf, type OpsBudgetFact, type OpsQuery } from "@/lib/ceo/ceo-ops-model";
import { buildClientCashflow } from "@/lib/ceo/radar-plan-model";
import { ceoPeriodRange, parseCeoPeriodValue } from "@/lib/ceo/ceo-period-model";
import {
  buildAgingChart,
  buildBudgetMonthly,
  buildCashKpis,
  buildCashMonthly,
  buildForecast,
  cashBalanceOf,
  debtKpisOf,
  expenseHref,
  forecastWindowOf,
  hasAnyValue,
  topCollect,
  topPay,
  type CashBankTxnFact,
} from "@/lib/ceo/ceo-cash-model";

const TODAY = "2026-12-22";
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const rangeOf = (ky: string) => ceoPeriodRange(parseCeoPeriodValue(ky, TODAY)!);

const txn = (p: Partial<CashBankTxnFact> = {}): CashBankTxnFact => ({
  date: "2026-12-05",
  direction: "IN",
  amount: 100,
  fee: 0,
  feeVat: 0,
  depositCollectionLegs: 0,
  ...p,
});

const aging = (items: Partial<AgingInput>[]) =>
  buildAging(
    items.map((i, n) => ({ id: `x${n}`, code: `C${n}`, label: null, dueDate: null, outstanding: 0, ...i })),
    day(TODAY),
  );

const budget = (p: Partial<OpsBudgetFact> = {}): OpsBudgetFact => ({
  id: "b1",
  period: "2026-12",
  status: "APPROVED",
  amountLimit: 50,
  projectName: "PRJ A",
  brandName: "Nhãn A",
  customerName: "Khách A",
  href: "/spaces/s1/customers/k1/brands/br1?tab=plan-budget",
  contractStatuses: ["Đã ký"],
  spends: [],
  ...p,
});

test("Thực thu / Thực chi theo giao dịch ngân hàng trong kỳ; Thực chi gồm phí; Dòng tiền thuần = thu − chi", () => {
  const txns = [
    txn({ amount: 1_000, depositCollectionLegs: 300 }),
    txn({ direction: "OUT", amount: 400, fee: 10, feeVat: 1 }),
    txn({ amount: 200, fee: 5 }), // phí trên giao dịch Vào vẫn trừ vào tiền
    txn({ date: "2026-11-30", amount: 9_999 }), // ngoài kỳ
  ];
  const k = buildCashKpis(txns, [], rangeOf("2026-12"));
  assert.equal(k.inflow, 1_200);
  assert.equal(k.outflow, 416);
  assert.equal(k.net, 784);
  assert.equal(k.depositCollection, 300);
});

test("AC4: cọc / thu hộ nằm trong Thực thu (dòng riêng), không quá số tiền giao dịch, chỉ giao dịch Vào; không vào doanh thu / Đã thu dịch vụ khối E", () => {
  const k = buildCashKpis(
    [txn({ amount: 100, depositCollectionLegs: 250 }), txn({ direction: "OUT", amount: 50, depositCollectionLegs: 50 })],
    [],
    rangeOf("2026-12"),
  );
  assert.equal(k.depositCollection, 100, "kẹp theo số tiền giao dịch; giao dịch Ra không tính");
  assert.equal(k.inflow, 100, "cọc vẫn nằm trong Thực thu");
  // Khối E (nguồn Đã thu / Dự thu dịch vụ của tab): hóa đơn Đặt cọc / Thu hộ chỉ vào cột riêng, không vào Doanh thu ghi nhận / Đã thu.
  const e = buildClientCashflow({
    period: parseCeoPeriodValue("2026-12", TODAY)!,
    invoices: [
      { customerId: "k1", customerName: "A", revenueType: "DEPOSIT", issueDate: "2026-12-02", gross: 500 },
      { customerId: "k1", customerName: "A", revenueType: "COLLECTION_3388", issueDate: "2026-12-02", gross: 700 },
    ],
    expenses: [],
    cashItems: [],
    brands: {},
    tiers: {},
  });
  assert.equal(e.total.recognized, 0);
  assert.equal(e.total.received, 0);
  assert.equal(e.total.deposit, 500);
  assert.equal(e.total.collection, 700);
});

test("AC3: Số dư tiền = số dư cuối tháng cuối của kỳ Finance nhập; chưa nhập → Chưa có dữ liệu (không phải 0)", () => {
  const st = [
    { month: "2026-11", closing: 5_000 },
    { month: "2026-12", closing: null },
    { month: "2026-06", closing: 0 },
  ];
  assert.deepEqual(cashBalanceOf(st, rangeOf("2026-11")), { kind: "value", month: "2026-11", amount: 5_000 });
  assert.deepEqual(cashBalanceOf(st, rangeOf("2026-12")), { kind: "missing", month: "2026-12" }, "dòng có nhưng chưa nhập Closing");
  assert.deepEqual(cashBalanceOf(st, rangeOf("2026-q2")), { kind: "value", month: "2026-06", amount: 0 }, "đã nhập 0 → hiện 0");
  assert.deepEqual(cashBalanceOf(st, rangeOf("2026-q3")), { kind: "missing", month: "2026-09" }, "quý → tháng cuối của quý");
  assert.deepEqual(cashBalanceOf(st, rangeOf("2026-ytd")), { kind: "missing", month: "2026-12" }, "từ đầu năm đến nay → tháng hiện tại");
  assert.deepEqual(cashBalanceOf(st, rangeOf("2027-ytd")), { kind: "missing", month: null }, "kỳ chưa bắt đầu");
});

test("AC7: đổi kỳ (tháng / quý / năm / từ đầu năm đến nay) → KPI và biểu đồ tính lại đúng kỳ; cộng các tháng = KPI", () => {
  const txns = [
    txn({ date: "2026-01-10", amount: 10 }),
    txn({ date: "2026-05-10", amount: 20 }),
    txn({ date: "2026-05-20", direction: "OUT", amount: 7 }),
    txn({ date: "2026-12-30", amount: 40 }), // sau hôm nay — ngoài YTD
    txn({ date: "2027-01-02", amount: 80 }),
  ];
  const cases: [string, number, number, number][] = [
    ["2026-05", 20, 7, 1],
    ["2026-q2", 20, 7, 3],
    ["2026", 70, 7, 12],
    ["2026-ytd", 30, 7, 12],
    ["2027-ytd", 0, 0, 0],
  ];
  for (const [ky, inflow, outflow, months] of cases) {
    const r = rangeOf(ky);
    const k = buildCashKpis(txns, [], r);
    const m = buildCashMonthly(txns, r);
    assert.equal(k.inflow, inflow, ky);
    assert.equal(k.outflow, outflow, ky);
    assert.equal(m.length, months, ky);
    assert.equal(m.reduce((s, p) => s + p.inflow, 0), k.inflow, `${ky} tổng tháng = KPI`);
    assert.equal(m.reduce((s, p) => s + p.net, 0), k.net, ky);
  }
});

test("AC2: Phải thu / Quá hạn / tuổi nợ = đúng số AR & AP của Finance (buildAging), cùng 4 khoảng", () => {
  const ar = aging([
    { dueDate: day("2026-12-30"), outstanding: 100 }, // chưa đến hạn
    { dueDate: day("2026-12-22"), outstanding: 50 }, // đến hạn hôm nay → chưa quá hạn
    { dueDate: day("2026-12-01"), outstanding: 30 }, // 21 ngày
    { dueDate: day("2026-10-01"), outstanding: 20 }, // > 60 ngày
    { dueDate: null, outstanding: 7 }, // chưa có hạn → Chưa đến hạn
    { dueDate: day("2026-10-01"), outstanding: 0 }, // đã thu đủ
  ]);
  const ap = aging([{ dueDate: day("2026-11-10"), outstanding: 15 }]);
  const d = debtKpisOf(ar);
  assert.equal(d.receivable, ar.total);
  assert.equal(d.receivable, 207);
  assert.equal(d.overdue, 50);
  assert.equal(d.overdueCount, 2);
  const chart = buildAgingChart(ar, ap);
  assert.deepEqual(
    chart.map((p) => p.key),
    ar.buckets.map((b) => b.key),
  );
  for (const p of chart) {
    assert.equal(p.receivable, ar.buckets.find((b) => b.key === p.key)!.total);
    assert.equal(p.payable, ap.buckets.find((b) => b.key === p.key)!.total);
  }
});

test("Dự báo 30/60/90: quá hạn / chưa có hạn → mốc 30 ngày; hạn sau 90 ngày ghi riêng", () => {
  assert.equal(forecastWindowOf(null), "D30");
  assert.equal(forecastWindowOf(-40), "D30");
  assert.equal(forecastWindowOf(30), "D30");
  assert.equal(forecastWindowOf(31), "D60");
  assert.equal(forecastWindowOf(90), "D90");
  assert.equal(forecastWindowOf(91), null);
  const ar = aging([
    { dueDate: day("2026-11-01"), outstanding: 10 }, // quá hạn
    { dueDate: null, outstanding: 5 }, // chưa có hạn
    { dueDate: day("2027-01-31"), outstanding: 20 }, // 40 ngày
    { dueDate: day("2027-06-01"), outstanding: 99 }, // sau 90 ngày
  ]);
  const ap = aging([{ dueDate: day("2027-03-01"), outstanding: 8 }]); // 69 ngày
  const f = buildForecast(ar.rows, ap.rows);
  assert.deepEqual(f.points, [
    { key: "D30", inflow: 15, outflow: 0, net: 15 },
    { key: "D60", inflow: 20, outflow: 0, net: 20 },
    { key: "D90", inflow: 0, outflow: 8, net: -8 },
  ]);
  assert.deepEqual(f.later, { inflow: 99, outflow: 0, count: 1 });
});

test("Top 5 cần thu: quá hạn trước rồi số tiền giảm dần; tối đa 5; ít hơn 5 → đúng số đang có; mở hóa đơn gốc", () => {
  const ar = aging([
    { code: "INV-A", dueDate: day("2027-01-30"), outstanding: 900 },
    { code: "INV-B", dueDate: day("2026-12-01"), outstanding: 10 },
    { code: "INV-C", dueDate: day("2026-11-01"), outstanding: 50 },
    { code: "INV-D", dueDate: null, outstanding: 500 },
    { code: "INV-E", dueDate: day("2027-02-01"), outstanding: 100 },
    { code: "INV-F", dueDate: day("2027-02-01"), outstanding: 1 },
  ]);
  const top = topCollect(ar.rows);
  assert.deepEqual(
    top.map((r) => r.code),
    ["INV-C", "INV-B", "INV-A", "INV-D", "INV-E"],
  );
  assert.equal(top[0].overdue, true);
  assert.equal(top[0].href, `/finance/invoices/${top[0].id}`);
  assert.equal(topCollect(ar.rows.slice(0, 2)).length, 2);
  assert.deepEqual(topCollect([]), []);
});

test("AC5: Top 5 cần chi = khoản chi chưa trả + yêu cầu chi Được chi; mở đúng hợp đồng / khoản chi / trang ngân sách của Nhãn", () => {
  const ap = aging([
    { id: "e1", code: "EXP-1", dueDate: day("2026-12-01"), outstanding: 10 },
    { id: "e2", code: "EXP-2", dueDate: day("2027-01-15"), outstanding: 300 },
  ]);
  const budgets = [
    budget({
      spends: [
        { id: "s1", item: "In ấn", amount: 200, result: "APPROVED", decidedYmd: "2026-12-02", requesterName: null },
        { id: "s2", item: "Bị chặn", amount: 999, result: "BLOCKED", decidedYmd: "2026-12-02", requesterName: null },
      ],
    }),
    budget({ id: "b2", status: "DRAFT", spends: [{ id: "s3", item: "Nháp", amount: 999, result: "APPROVED", decidedYmd: "2026-12-02", requesterName: null }] }),
  ];
  const top = topPay(ap.rows, { e1: "con1", e2: null }, budgets);
  assert.deepEqual(
    top.map((r) => [r.kind, r.code]),
    [
      ["EXPENSE", "EXP-1"],
      ["EXPENSE", "EXP-2"],
      ["SPEND", "In ấn"],
    ],
  );
  assert.equal(top[0].href, "/finance/contracts/con1");
  assert.equal(top[1].href, "/finance?tab=expense&sub=expenses&edit=e2");
  assert.equal(top[2].href, "/spaces/s1/customers/k1/brands/br1?tab=plan-budget");
  assert.equal(top[2].overdue, false);
  assert.equal(expenseHref("a b", null), "/finance?tab=expense&sub=expenses&edit=a%20b");
});

test("Ngân sách duyệt so với Đã chi theo tháng: cộng các tháng = 2 thẻ Ngân sách / Đã chi", () => {
  const spend = (id: string, amount: number, result = "APPROVED") => ({ id, item: id, amount, result, decidedYmd: "2026-04-02", requesterName: null });
  const budgets = [
    budget({ period: "2026-04", amountLimit: 100, spends: [spend("a", 30), spend("b", 99, "BLOCKED")] }),
    budget({ id: "b2", period: "2026-06", amountLimit: 50, spends: [spend("c", 5)] }),
  ];
  const r = rangeOf("2026-q2");
  const q: OpsQuery = { period: r, ky: "2026-q2", status: null, card: null };
  const points = buildBudgetMonthly(budgets, r.months);
  assert.deepEqual(points, [
    { month: "2026-04", budget: 100, spent: 30 },
    { month: "2026-05", budget: 0, spent: 0 },
    { month: "2026-06", budget: 50, spent: 5 },
  ]);
  const cards = buildOpsSummary({ contracts: [], invoices: [], budgets }, q, TODAY);
  assert.equal(points.reduce((s, p) => s + p.budget, 0), cards.budget);
  assert.equal(points.reduce((s, p) => s + p.spent, 0), cards.spent);
  assert.equal(hasAnyValue(buildBudgetMonthly([], opsPeriodOf("2026-12").months)), false, "không có số → Chưa có dữ liệu");
});

test("AC1 / AC2 / AC6: máy chủ dùng đúng nguồn của Finance và Tab 1, trang chỉ nạp số khi có finance.view", () => {
  const root = process.cwd();
  const server = readFileSync(join(root, "src/lib/ceo/ceo-cash-server.ts"), "utf8");
  assert.match(server, /buildArApAging\(/, "Phải thu / tuổi nợ từ AR & AP Finance");
  assert.match(server, /loadPlanView\(/, "Đã thu / Dự thu dịch vụ từ khối E Tab 1");
  assert.doesNotMatch(server, /agingBucketOf|daysOverdue\(/, "không viết luật tuổi nợ thứ hai");
  const queries = readFileSync(join(root, "src/lib/finance/finance-queries.ts"), "utf8");
  assert.match(queries, /export async function loadArApAging[\s\S]*?requireFinanceRecon\(\);\s*return buildArApAging\(scope\);/, "màn Finance dùng cùng hàm tính");
  const page = readFileSync(join(root, "src/app/(dashboard)/ceo/page.tsx"), "utf8");
  assert.match(page, /finance\.canView \?[\s\S]*<CeoCashTab/, "phần số chỉ vẽ khi có finance.view");
});
