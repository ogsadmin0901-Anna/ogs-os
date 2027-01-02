import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agingAlerts,
  bankBalanceAt,
  buildDashboard,
  dashboardAsOf,
  dashboardChartMonths,
  dashboardRange,
  outstandingOf,
  payableOf,
  pnlByMonth,
  pnlPeriodKeyOf,
  receivableOf,
  unmatchedOf,
  type DashExpense,
  type DashInvoice,
} from "./finance-dashboard-model";
import { buildAging, type AgingView } from "./finance-formulas";
import { buildPnlReport, EMPTY_FILTERS, parsePeriodKey, PNL_ROW_KEYS } from "./pnl-model";
import { buildSheet06B, type MonthRow } from "./bank-sheet06-model";
import { inRevenuePeriod } from "./revenue-recognition";

// OGS-401: tab Tổng quan V4 — dữ liệu giả. AC2 (cùng số tab P&L / tab Công nợ), AC3 (cọc / thu hộ), AC6 (không hiện 0 giả), AC8 (số dư NH).

const M = 1_000_000;
const inv = (issueDate: string | null, amountExVat: number, revenueType = "REVENUE", revenueRecognitionDate: string | null = null, docUrl: string | null = "https://doc"): DashInvoice => ({
  issueDate,
  revenueRecognitionDate,
  amountExVat,
  vatRate: 0,
  revenueType,
  docUrl,
});
const exp = (date: string, amountExVat: number, hasContract = true, ccCode: string | null = "CC01", categoryId: string | null = null): DashExpense => ({
  date,
  amountExVat,
  hasContract,
  ccCode,
  categoryId,
});
const NO_AGING: AgingView = buildAging([], new Date("2026-12-31T00:00:00Z"));
const bankRows = (statements: { month: string; opening: number | null }[], txns: { date: string; moneyIn?: number; moneyOut?: number; fee?: number; feeVat?: number }[]): MonthRow[] =>
  buildSheet06B(
    statements.map((s) => ({ month: s.month, opening: s.opening, totalCredit: null, totalDebit: null, closing: null })),
    txns.map((t) => ({ date: t.date, moneyIn: t.moneyIn ?? 0, moneyOut: t.moneyOut ?? 0, fee: t.fee ?? 0, feeVat: t.feeVat ?? 0 })),
  );
type Input = Parameters<typeof buildDashboard>[0];
const dash = (extra: Partial<Input> = {}) =>
  buildDashboard({
    from: "2026-12-01",
    to: "2026-12-31",
    today: "2026-12-30",
    scoped: false,
    invoices: [],
    expenses: [],
    bankRows: [],
    ar: NO_AGING,
    ap: NO_AGING,
    bankTxns: [],
    docExpenses: [],
    ...extra,
  });

test("Kỳ = trọn các tháng từ tháng của Từ tới tháng của Đến; biểu đồ 3 tháng kết thúc ở tháng cuối; công nợ tới cuối kỳ (kỳ hiện tại: hôm nay)", () => {
  assert.deepEqual(dashboardRange("2026-12-01", "2026-12-31"), { fromMonth: "2026-12", toMonth: "2026-12", months: ["2026-12"], from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(dashboardRange("2026-11-15", "2027-01-03").months, ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(dashboardRange("2026-11-15", "2027-01-03").to, "2027-01-31");
  assert.deepEqual(dashboardChartMonths("2027-01"), ["2026-11", "2026-12", "2027-01"]);
  assert.equal(dashboardAsOf(dashboardRange("2026-11-01", "2026-11-30"), "2026-12-30"), "2026-11-30");
  assert.equal(dashboardAsOf(dashboardRange("2026-12-01", "2026-12-31"), "2026-12-30"), "2026-12-30");
  assert.equal(pnlPeriodKeyOf(dashboardRange("2026-12-01", "2026-12-31")), "2026-12");
  assert.equal(pnlPeriodKeyOf(dashboardRange("2026-10-01", "2026-12-31")), "2026-Q4");
  assert.equal(pnlPeriodKeyOf(dashboardRange("2026-01-01", "2026-12-31")), "2026");
});

test("AC1: kỳ có dữ liệu → đủ 4 KPI, Thu / Chi thực tế, dòng tiền ròng, biểu đồ, P&L nhanh 4 dòng + tỷ lệ", () => {
  const v = dash({
    invoices: [inv("2026-12-05", 1_200 * M)],
    expenses: [exp("2026-12-06", 500 * M), exp("2026-12-07", 340 * M, false, "CC02", "fincat_ga")],
    bankRows: bankRows([{ month: "2026-12", opening: 250 * M }], [{ date: "2026-12-02", moneyIn: 900 * M }, { date: "2026-12-03", moneyOut: 600 * M, fee: 18 * M, feeVat: 2 * M }]),
  });
  assert.equal(v.empty, false);
  assert.equal(v.current, true);
  assert.equal(v.revenue, 1_200 * M);
  assert.equal(v.bank.closing, 530 * M);
  assert.equal(v.bank.moneyIn, 900 * M);
  assert.equal(v.bank.totalOut, 620 * M);
  assert.deepEqual(v.chart.map((c) => c.month), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(v.chart.at(-1), { month: "2026-12", moneyIn: 900 * M, totalOut: 620 * M });
  assert.deepEqual(v.pnl.values, { REVENUE: 1_200 * M, GROSS: 700 * M, EBITDA: 360 * M, NPAT: 360 * M });
  assert.equal(v.pnl.npatRatio, 0.3);
});

test("AC2: Doanh thu, Lãi gộp, EBITDA, NPAT = buildPnlReport của tab P&L cùng kỳ, cùng D1 (ngày ghi nhận, trống thì ngày hóa đơn)", () => {
  const invoices = [
    inv("2026-11-28", 100 * M, "REVENUE", "2026-12-02"), // ngày ghi nhận tháng 12 → vào tháng 12
    inv("2026-12-03", 70 * M, "REVENUE", "2027-01-05"), // ngày ghi nhận tháng 1 → không vào tháng 12
    inv("2026-12-10", 30 * M), // hóa đơn cũ trống ngày ghi nhận → theo ngày hóa đơn
    inv(null, 999 * M), // trống cả 2 ngày → không vào kỳ nào
  ];
  const expenses = [exp("2026-12-05", 40 * M), exp("2026-12-09", 10 * M, false, "CC03", "fincat_payroll")];
  const v = dash({ invoices, expenses });
  // Đường đi của tab P&L: DB lọc revenueDateWhere(kỳ) rồi buildPnlReport.
  const period = parsePeriodKey("2026-12")!;
  const report = buildPnlReport({
    period,
    filters: EMPTY_FILTERS,
    invoices: invoices.filter((i) => inRevenuePeriod({ revenueRecognitionDate: i.revenueRecognitionDate ?? null, issueDate: i.issueDate }, "2026-12-01", "2026-12-31")),
    expenses,
    plan: [],
  });
  const actual = (k: string) => {
    const c = report.rows.find((r) => r.key === k)!.actual;
    return c.t === "num" ? c.v : NaN;
  };
  assert.equal(v.revenue, 130 * M);
  assert.equal(v.revenue, actual("REVENUE"));
  assert.equal(v.pnl.values.GROSS, actual("GROSS"));
  assert.equal(v.pnl.values.EBITDA, actual("EBITDA"));
  assert.equal(v.pnl.values.NPAT, actual("NPAT"));
});

test("AC2: Phải thu / Phải trả = tổng AR & AP Tracker (cùng bảng tuổi nợ của tab Công nợ); quá hạn tách riêng", () => {
  const today = new Date("2026-12-30T00:00:00Z");
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const ar = buildAging(
    [
      { id: "a", code: "INV-1", label: null, dueDate: d("2026-12-01"), outstanding: 150 * M },
      { id: "b", code: "INV-2", label: null, dueDate: d("2027-01-03"), outstanding: 120 * M },
      { id: "c", code: "INV-3", label: null, dueDate: d("2027-02-01"), outstanding: 80 * M },
      { id: "d", code: "INV-4", label: null, dueDate: null, outstanding: -5 * M }, // thu thừa — không trừ
    ],
    today,
  );
  const ap = buildAging([{ id: "e", code: "EXP-1", label: null, dueDate: d("2026-12-20"), outstanding: 30 * M }, { id: "f", code: "EXP-2", label: null, dueDate: null, outstanding: 30 * M }], today);
  const v = dash({ ar, ap, invoices: [inv("2026-12-05", 1)] });
  assert.equal(v.receivable.total, ar.total);
  assert.equal(v.receivable.total, 350 * M);
  assert.equal(v.receivable.overdue, 150 * M);
  assert.equal(v.payable.total, ap.total);
  assert.equal(v.payable.overdue, 30 * M);
  const a = agingAlerts(ar);
  assert.deepEqual(a.overdue, { count: 1, amount: 150 * M });
  assert.deepEqual(a.dueSoon, { count: 1, amount: 120 * M }); // còn 4 ngày tới hạn
  assert.deepEqual(
    v.alerts.map((x) => [x.key, x.target, x.count, x.amount]),
    [
      ["AR_OVERDUE", "ar", 1, 150 * M],
      ["AP_OVERDUE", "ap", 1, 30 * M],
      ["AR_DUE", "ar", 1, 120 * M],
    ],
  );
});

test("AC3: hóa đơn Đặt cọc / Thu hộ trong kỳ không làm tăng Doanh thu ghi nhận, nhưng tiền về vẫn vào Thu thực tế", () => {
  const base = dash({ invoices: [inv("2026-12-05", 100 * M)], bankRows: bankRows([], [{ date: "2026-12-06", moneyIn: 100 * M }]) });
  const withHeld = dash({
    invoices: [inv("2026-12-05", 100 * M), inv("2026-12-10", 50 * M, "DEPOSIT"), inv("2026-12-12", 30 * M, "COLLECTION_3388")],
    bankRows: bankRows([], [{ date: "2026-12-06", moneyIn: 100 * M }, { date: "2026-12-11", moneyIn: 50 * M }, { date: "2026-12-13", moneyIn: 30 * M }]),
  });
  assert.equal(withHeld.revenue, base.revenue);
  assert.equal(withHeld.revenue, 100 * M);
  assert.equal(withHeld.pnl.values.REVENUE, 100 * M);
  assert.equal(withHeld.bank.moneyIn, base.bank.moneyIn + 80 * M);
  assert.equal(withHeld.held, 80 * M);
});

test("AC8 + OGS-449: Số dư NH = đầu kỳ + vào Y − ra Z; đầu kỳ = cuối kỳ trước trên OS (kỳ đầu tiên = Opening FO); chưa có Opening FO nào → null", () => {
  const rows = bankRows(
    [
      { month: "2026-11", opening: 100 * M },
      { month: "2026-12", opening: 250 * M },
    ],
    [{ date: "2026-11-03", moneyIn: 999 * M }, { date: "2026-12-02", moneyIn: 900 * M }, { date: "2026-12-03", moneyOut: 600 * M, fee: 15 * M, feeVat: 5 * M }],
  );
  const v = dash({ bankRows: rows });
  assert.equal(v.bank.opening, 1_099 * M); // cuối 11/2026 = 100 + 999 (Opening FO 250 của 12/2026 bị bỏ qua)
  assert.equal(v.bank.closing, 1_099 * M + 900 * M - 620 * M);
  const carried = dash({ bankRows: bankRows([{ month: "2026-11", opening: 100 * M }], [{ date: "2026-11-03", moneyIn: 999 * M }, { date: "2026-12-02", moneyIn: 900 * M }]) });
  assert.equal(carried.bank.opening, 1_099 * M);
  assert.equal(carried.bank.closing, 1_999 * M);
  const noOpening = dash({ bankRows: bankRows([], [{ date: "2026-12-02", moneyIn: 900 * M }]) });
  assert.equal(noOpening.bank.opening, null);
  assert.equal(noOpening.bank.closing, null);
  assert.equal(noOpening.bank.moneyIn, 900 * M); // Thu thực tế vẫn hiện
  assert.equal(noOpening.empty, false);
});

test("AC6: kỳ không có hóa đơn, khoản chi, giao dịch NH, đầu kỳ → trống (không hiện 0); thiếu từng phần → null / chưa có dữ liệu", () => {
  assert.equal(dash().empty, true);
  const onlyExpense = dash({ expenses: [exp("2026-12-05", 10 * M)] });
  assert.equal(onlyExpense.empty, false);
  assert.equal(onlyExpense.revenue, null); // chưa có hóa đơn Doanh thu → "Chưa có dữ liệu"
  assert.equal(onlyExpense.pnl.npatRatio, null); // Doanh thu chưa có → N/A
  assert.equal(onlyExpense.bank.hasActivity, false); // Thu / Chi thực tế → "Chưa có dữ liệu"
  assert.equal(dash({ invoices: [inv("2026-12-05", 0)] }).pnl.npatRatio, null); // Doanh thu = 0 → N/A
  assert.equal(dash({ invoices: [inv("2026-12-05", 1, "DEPOSIT")] }).revenue, null);
});

test("Việc cần xử lý: giao dịch NH chưa khớp (lệch > 1₫) + hóa đơn / khoản chi thiếu chứng từ trong kỳ", () => {
  assert.deepEqual(
    unmatchedOf([
      { direction: "IN", amount: 100, matched: 100 },
      { direction: "IN", amount: 100, matched: 99 }, // lệch 1₫ → khớp
      { direction: "OUT", amount: 50 * M, matched: 0 },
      { direction: "IN", amount: 30 * M, matched: 10 * M },
    ]),
    { count: 2, amount: 70 * M },
  );
  const v = dash({
    invoices: [inv("2026-12-05", 10 * M, "REVENUE", null, null), inv("2026-12-06", 5 * M, "REVENUE", null, "  "), inv("2026-12-07", 7 * M)],
    docExpenses: [
      { amountExVat: 2 * M, vatRate: 10, docUrl: null },
      { amountExVat: 1 * M, vatRate: 10, docUrl: "https://x" },
    ],
    bankTxns: [{ direction: "OUT", amount: 50 * M, matched: 0 }],
  });
  assert.deepEqual(
    v.alerts.map((x) => [x.key, x.target, x.count, x.amount]),
    [
      ["UNMATCHED", "recon", 1, 50 * M],
      ["DOC_INVOICE", "invoices", 2, 15 * M],
      ["DOC_EXPENSE", "expenses", 1, 2_200_000],
    ],
  );
});

test("Hàm cũ giữ nguyên cho Trang chủ Finance / CEO: Số dư vào − ra, Phải thu, Phải trả", () => {
  const bank = [
    { date: "2026-12-01", direction: "IN", amount: 500 * M },
    { date: "2026-12-02", direction: "OUT", amount: 120 * M },
    { date: "2027-01-02", direction: "IN", amount: 999 * M },
  ];
  assert.equal(bankBalanceAt(bank, "2026-12-31"), 380 * M);
  const a = { amountExVat: 100 * M, vatRate: 10, received: 40 * M };
  assert.equal(outstandingOf(a), 70 * M);
  assert.equal(receivableOf([a, { amountExVat: 10 * M, vatRate: 10, received: 20 * M }]), 70 * M);
  assert.equal(payableOf([{ amountExVat: 10 * M, vatRate: 10 }, { amountExVat: 30 * M, vatRate: 10 }]), 44 * M);
});

test("P&L theo tháng (file Xuất Excel): cùng dòng / cách tính tab P&L, theo D1", () => {
  const invoices = [inv("2026-11-03", 100 * M), inv("2026-11-20", 200 * M, "REVENUE", "2026-12-03"), inv("2026-12-04", 50 * M, "DEPOSIT")];
  const expenses = [
    exp("2026-12-05", 40 * M),
    exp("2027-01-05", 5 * M, false, "CC02", "fincat_sales"),
    exp("2027-01-06", 1 * M, false, "CC09"),
    exp("2027-01-07", 2 * M, false, null),
    exp("2027-01-08", 3 * M, false, "CC03", "fincat_payroll"),
  ];
  const pnl = pnlByMonth(["2026-11", "2026-12", "2027-01"], invoices, expenses);
  assert.deepEqual(pnl.rows.map((r) => r.key), [...PNL_ROW_KEYS]);
  const row = (key: string) => pnl.rows.find((r) => r.key === key)!.cells.map((c) => (c.t === "num" ? c.v : c.t));
  assert.deepEqual(row("REVENUE"), [100 * M, 200 * M, 0]);
  assert.deepEqual(row("GROSS"), [100 * M, 160 * M, 0]);
  assert.deepEqual(row("EBITDA"), [100 * M, 160 * M, -11 * M]);
  assert.deepEqual(row("NPAT"), [100 * M, 160 * M, -11 * M]);
});

test("OGS-449 (AC3): Thu / Chi thực tế bỏ giao dịch Gửi tiền có kỳ hạn / Tất toán tiền gửi → 2 dòng riêng; số dư tài khoản giữ nguyên; biểu đồ cũng bỏ", () => {
  const v = dash({
    bankRows: bankRows(
      [{ month: "2026-12", opening: 250 * M }],
      [
        { date: "2026-12-02", moneyIn: 900 * M },
        { date: "2026-12-03", moneyOut: 600 * M, fee: 18 * M, feeVat: 2 * M },
        { date: "2026-12-16", moneyOut: 50 * M },
        { date: "2026-12-20", moneyIn: 31 * M },
      ],
    ),
    depositTxns: [
      { date: "2026-12-16", direction: "OUT", amount: 50 * M, cashflowCategory: "Gửi tiền có kỳ hạn" },
      { date: "2026-12-20", direction: "IN", amount: 31 * M, cashflowCategory: "Tất toán tiền gửi" },
    ],
    deposits: [{ kind: "CD", status: "HOLDING", openDate: "2026-12-16", closedDate: null, principal: 50 * M, faceValue: null }],
  });
  // Số dư tài khoản thanh toán = đầu kỳ + mọi tiền vào − mọi tiền ra (không đổi).
  assert.equal(v.bank.closing, (250 + 900 + 31 - 620 - 50) * M);
  assert.deepEqual(v.cash, { actualIn: 900 * M, actualOut: 620 * M, net: 280 * M, toDeposit: 50 * M, fromDeposit: 31 * M, capital: 0 });
  // Dòng tiền ròng KHÔNG còn bằng mức thay đổi số dư (chênh đúng phần tiền gửi).
  assert.equal(v.bank.closing! - v.bank.opening! - v.cash.net, v.cash.fromDeposit - v.cash.toDeposit);
  assert.deepEqual(v.chart.at(-1), { month: "2026-12", moneyIn: 900 * M, totalOut: 620 * M });
  // 4 ô tại ngày cuối kỳ: CCTG chưa có mệnh giá → giá mua + đếm cảnh báo.
  assert.deepEqual(
    { checking: v.assets.checking, savings: v.assets.savings, cd: v.assets.cd, total: v.assets.total, missing: v.assets.cdMissingFace, asOf: v.assets.asOf },
    { checking: v.bank.closing, savings: 0, cd: 50 * M, total: v.bank.closing! + 50 * M, missing: 1, asOf: "2026-12-31" },
  );
});

const capTxn = (code: string, date: string, amount: number, cashflowCategory: string | null = "Góp vốn", direction = "IN") => ({
  id: code,
  code,
  date,
  amount,
  direction,
  cashflowCategory,
  counterparty: "Chủ sở hữu",
  content: null,
});
// Dữ liệu 2026 theo bổ sung của Anna: 5 đợt, tổng 500.000.000.
const CAPITAL_2026 = [
  capTxn("BNK-2026-0001", "2026-01-21", 10 * M),
  capTxn("BNK-2026-0004", "2026-01-22", 30 * M),
  capTxn("BNK-2026-0011", "2026-02-06", 20 * M),
  capTxn("BNK-2026-0057", "2026-03-30", 50 * M),
  capTxn("BNK-2026-0066", "2026-04-07", 390 * M),
];

test("OGS-449 (AC7): Vốn góp cả năm 2026 = 500.000.000 (5 đợt); Thu thực tế không gồm góp vốn → dòng riêng Góp vốn; biểu đồ cũng bỏ", () => {
  const v = dash({
    from: "2026-01-01",
    to: "2026-12-31",
    today: "2027-01-02",
    bankRows: bankRows(
      [{ month: "2026-01", opening: 0 }],
      [
        { date: "2026-01-21", moneyIn: 10 * M },
        { date: "2026-01-22", moneyIn: 30 * M },
        { date: "2026-02-06", moneyIn: 20 * M },
        { date: "2026-03-30", moneyIn: 50 * M },
        { date: "2026-04-07", moneyIn: 390 * M },
        { date: "2026-05-10", moneyIn: 80 * M },
        { date: "2026-06-10", moneyOut: 30 * M },
      ],
    ),
    capitalTxns: [...CAPITAL_2026, capTxn("BNK-2026-0100", "2026-05-10", 80 * M, "Thu tiền khách hàng"), capTxn("BNK-2026-0101", "2026-06-10", 30 * M, "Góp vốn", "OUT")],
  });
  assert.equal(v.capital.total, 500 * M);
  assert.equal(v.capital.count, 5);
  assert.equal(v.capital.inPeriod, 500 * M);
  assert.deepEqual(v.capital.rows.map((r) => r.code), ["BNK-2026-0001", "BNK-2026-0004", "BNK-2026-0011", "BNK-2026-0057", "BNK-2026-0066"]);
  assert.equal(v.cash.capital, 500 * M);
  assert.equal(v.cash.actualIn, 80 * M);
  assert.equal(v.cash.net, 50 * M);
  assert.deepEqual(v.chart.find((c) => c.month === "2026-04"), { month: "2026-04", moneyIn: 0, totalOut: 0 });
  // Số dư tài khoản không đổi: vẫn gồm tiền góp vốn.
  assert.equal(v.bank.closing, 550 * M);
});

test("OGS-449 (AC6): kỳ 01/2027 — Số dư đầu kỳ TK thanh toán = cuối 12/2026 trên OS (không báo thiếu Opening), Tổng tiền đầu kỳ gồm tiền gửi / CCTG; Vốn góp lũy kế", () => {
  const rows = bankRows(
    [{ month: "2026-01", opening: 0 }],
    [
      { date: "2026-01-21", moneyIn: 500 * M },
      { date: "2026-11-03", moneyOut: 242_548_000 },
      { date: "2026-12-29", moneyOut: 135_051_198 },
    ],
  );
  const deposits = [
    { kind: "SAVINGS" as const, status: "HOLDING" as const, openDate: "2026-11-03", closedDate: null, principal: 40 * M, faceValue: null },
    { kind: "CD" as const, status: "HOLDING" as const, openDate: "2026-11-03", closedDate: null, principal: 202_548_000, faceValue: 200 * M },
    { kind: "CD" as const, status: "HOLDING" as const, openDate: "2027-01-05", closedDate: null, principal: 10 * M, faceValue: null },
  ];
  const v = dash({ from: "2027-01-01", to: "2027-01-31", today: "2027-01-02", bankRows: rows, deposits, capitalTxns: CAPITAL_2026 });
  assert.equal(v.bank.opening, 122_400_802);
  assert.equal(v.bank.openingSource, "CARRIED");
  assert.equal(v.openingAssets.asOf, "2026-12-31");
  assert.equal(v.openingAssets.checking, 122_400_802);
  assert.equal(v.openingAssets.savings, 40 * M);
  assert.equal(v.openingAssets.cd, 200 * M); // CCTG mở 05/01/2027 chưa tính vào đầu kỳ
  assert.equal(v.openingAssets.total, 122_400_802 + 240 * M);
  assert.equal(v.assets.cd, 210 * M);
  assert.equal(v.capital.total, 500 * M);
  assert.equal(v.capital.inPeriod, 0);
  assert.equal(v.cash.capital, 0);
  // Kỳ đầu tiên 01/2026: đầu kỳ từ FO.
  const jan = dash({ from: "2026-01-01", to: "2026-01-31", today: "2027-01-02", bankRows: rows, capitalTxns: CAPITAL_2026 });
  assert.equal(jan.bank.openingSource, "FO");
  assert.equal(jan.openingAssets.checking, 0);
  assert.equal(jan.capital.total, 40 * M);
  assert.equal(jan.capital.total - jan.capital.inPeriod, 0);
});
