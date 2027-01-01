import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  fullYearOf,
  inPeriod,
  isYearPeriod,
  missingMonthsOf,
  monthSlash,
  periodMonthsOf,
  yearBounds,
  yearMonths,
  yearPeriodOptions,
} from "./finance-year-period";
import { buildSheet06B, type MonthRow } from "./bank-sheet06-model";
import {
  bankPeriodOf,
  bankPeriodOfRange,
  bankPeriodSummary,
  bankSummaryOfPeriod,
  bankYearSummary,
  filterBankRows,
  reconCounts,
  reconQueue,
  type BankTxnLike,
} from "./bank-tab-model";
import { bankBalanceOf } from "./bank-balance-model";
import { buildDashboard, dashboardChartMonthsOf, dashboardRange, dashboardYearOf, type DashExpense, type DashInvoice } from "./finance-dashboard-model";
import { buildAging } from "./finance-formulas";
import { buildPnlReport, EMPTY_FILTERS, parsePeriodKey } from "./pnl-model";
import { inRevenuePeriod } from "./revenue-recognition";
import { SHEET05_COLUMNS, type Sheet05Record } from "./bank-sheet05-model";

// OGS-434 — kỳ "Cả năm YYYY" ở Tổng quan, Hóa đơn, Khoản chi, Ngân hàng & Đối soát. Dữ liệu thử (không phải số thật).

const M = 1_000_000;
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// ---------- Kỳ năm ----------

test("AC1: lựa chọn Cả năm từ 2026 tới năm hiện tại, mới trước — không có năm trước 2026", () => {
  assert.deepEqual(yearPeriodOptions("2027-01"), ["2027", "2026"]);
  assert.deepEqual(yearPeriodOptions("2026-05"), ["2026"]);
  // Giờ máy lệch về trước 2026 → vẫn có 2026, không có 2025.
  assert.deepEqual(yearPeriodOptions("2025-12"), ["2026"]);
  // Link tay tới năm sau → thêm vào cho ô hiện đúng; năm trước 2026 không thêm.
  assert.deepEqual(yearPeriodOptions("2027-01", "2028"), ["2028", "2027", "2026"]);
  assert.deepEqual(yearPeriodOptions("2027-01", "2025"), ["2027", "2026"]);
  assert.deepEqual(yearPeriodOptions("2027-01", "2026-05"), ["2027", "2026"]);
});

test("Kỳ năm lưu bằng from / to = 01/01 – 31/12; chỉ trọn năm mới là kỳ năm (link cũ from / to bất kỳ giữ như trước)", () => {
  assert.deepEqual(yearBounds("2026"), { from: "2026-01-01", to: "2026-12-31" });
  assert.equal(fullYearOf("2026-01-01", "2026-12-31"), "2026");
  assert.equal(fullYearOf("2026-01-01", "2026-12-30"), null);
  assert.equal(fullYearOf("2026-01-02", "2026-12-31"), null);
  assert.equal(fullYearOf("2026-01-01", "2027-12-31"), null);
  assert.equal(fullYearOf("2026-12-01", "2026-12-31"), null);
  assert.equal(isYearPeriod("2026"), true);
  assert.equal(isYearPeriod("2026-12"), false);
  assert.deepEqual(yearMonths("2026"), ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(periodMonthsOf("2026-07"), ["2026-07"]);
  assert.equal(periodMonthsOf("2027").length, 12);
  assert.equal(inPeriod("2026-07-15", "2026"), true);
  assert.equal(inPeriod("2026-07-15", "2026-07"), true);
  assert.equal(inPeriod("2026-07-15", "2026-08"), false);
  assert.equal(inPeriod("2027-01-01", "2026"), false);
  assert.equal(monthSlash("2026-12"), "12/2026");
});

test("Tháng thiếu dữ liệu: chỉ tháng đã qua / đang chạy; tháng chưa tới của năm đang chạy không tính thiếu", () => {
  assert.deepEqual(missingMonthsOf(["2026-01", "2026-02"], yearMonths("2026"), "2027-01").length, 10);
  assert.deepEqual(missingMonthsOf(yearMonths("2026").slice(0, 11), yearMonths("2026"), "2027-01"), ["2026-12"]);
  // 2027 mới có tháng 01 → không liệt kê 02…12.
  assert.deepEqual(missingMonthsOf(["2027-01"], yearMonths("2027"), "2027-01"), []);
  assert.deepEqual(missingMonthsOf([], yearMonths("2027"), "2027-01"), ["2027-01"]);
});

// ---------- Ngân hàng & Đối soát ----------

const statement = (month: string, opening: number | null, closing: number | null = null) => ({ month, opening, totalCredit: null, totalDebit: null, closing });
/** FO có dữ liệu ngân hàng 01–11/2026, chưa có tháng 12 (đúng ví dụ mục 9 spec). Mỗi tháng vào 10tr, ra 4tr + phí 0,1tr. */
function foRows(opts: { dec?: boolean; janOpening?: number | null; decClosing?: number | null } = {}): MonthRow[] {
  const months = yearMonths("2026").filter((m) => opts.dec || m !== "2026-12");
  const janOpening = opts.janOpening === undefined ? 50 * M : opts.janOpening;
  return buildSheet06B(
    months.map((m, i) => statement(m, i === 0 ? janOpening : 1_000 * M + i, m === "2026-12" ? (opts.decClosing ?? null) : 999 * M)),
    months.flatMap((m) => [
      { date: `${m}-05`, moneyIn: 10 * M, moneyOut: 0, fee: 0, feeVat: 0 },
      { date: `${m}-20`, moneyIn: 0, moneyOut: 4 * M, fee: 90_000, feeVat: 10_000 },
    ]),
  );
}

test("AC2 / AC4: Ngân hàng cả năm — Vào / Ra = tổng 12 tháng, Đầu kỳ = Opening tháng 01 (không cộng dồn 12 số dư), Cuối = Đầu + Vào − Ra", () => {
  const rows = foRows({ dec: true, decClosing: 50 * M + 120 * M - 49_200_000 });
  const y = bankYearSummary(rows, "2026", "2027-01");
  const monthly = yearMonths("2026").map((m) => bankPeriodSummary(rows, m));
  assert.equal(y.month, "2026");
  assert.equal(y.moneyIn, monthly.reduce((s, m) => s + m.moneyIn, 0));
  assert.equal(y.moneyIn, 120 * M);
  assert.equal(y.totalOut, monthly.reduce((s, m) => s + m.totalOut, 0));
  assert.equal(y.totalOut, 49_200_000);
  assert.equal(y.fees, 1_200_000);
  // Opening các tháng sau (1.000tr+) KHÔNG được cộng vào.
  assert.equal(y.opening, 50 * M);
  assert.equal(y.closing, 50 * M + 120 * M - 49_200_000);
  // Chênh lệch cả năm theo Closing tháng 12.
  assert.equal(y.statementClosing, 50 * M + 120 * M - 49_200_000);
  assert.equal(y.diff, 0);
  assert.deepEqual(y.missingMonths, []);
  // Cùng hàm số dư với Tổng quan / CEO.
  const b = bankBalanceOf(rows, "2026-01", "2026-12");
  assert.deepEqual([y.opening, y.moneyIn, y.totalOut, y.closing], [b.opening, b.moneyIn, b.totalOut, b.closing]);
});

test("AC4 / mục 9: FO có 01–11/2026, chưa có tháng 12 → ghi thiếu 12/2026, chênh lệch cả năm Chưa có (không lấy Closing tháng khác)", () => {
  const y = bankYearSummary(foRows(), "2026", "2027-01");
  assert.deepEqual(y.missingMonths, ["2026-12"]);
  assert.equal(y.statementClosing, null);
  assert.equal(y.diff, null);
  assert.equal(y.opening, 50 * M);
  assert.equal(y.moneyIn, 110 * M);
  // Có tháng 12 nhưng thiếu Closing sao kê tháng 12 → vẫn Chưa có.
  const noDecClosing = bankYearSummary(foRows({ dec: true, decClosing: null }), "2026", "2027-01");
  assert.equal(noDecClosing.diff, null);
  assert.deepEqual(noDecClosing.missingMonths, []);
});

test("AC4: thiếu Opening tháng 01 → Đầu kỳ và Cuối kỳ Chưa có (null), không tự bù", () => {
  const y = bankYearSummary(foRows({ dec: true, janOpening: null, decClosing: 100 * M }), "2026", "2027-01");
  assert.equal(y.opening, null);
  assert.equal(y.closing, null);
  assert.equal(y.diff, null);
  assert.equal(y.moneyIn, 120 * M);
});

test("Năm đang chạy (2027 mới có tháng 01): tháng chưa tới không bị liệt kê là thiếu", () => {
  const rows = buildSheet06B([statement("2027-01", 80 * M)], [{ date: "2027-01-03", moneyIn: 5 * M, moneyOut: 0, fee: 0, feeVat: 0 }]);
  const y = bankYearSummary(rows, "2027", "2027-01");
  assert.deepEqual(y.missingMonths, []);
  assert.equal(y.opening, 80 * M);
  assert.equal(y.closing, 85 * M);
  assert.equal(y.diff, null);
});

test("AC5: kỳ tháng của tab Ngân hàng y như trước (bankSummaryOfPeriod = bankPeriodSummary, không có missingMonths)", () => {
  const rows = foRows({ dec: true, decClosing: 10 * M });
  for (const m of ["2026-01", "2026-06", "2026-12", "2027-01"]) assert.deepEqual(bankSummaryOfPeriod(rows, m, "2027-01"), bankPeriodSummary(rows, m));
  assert.equal(bankSummaryOfPeriod(rows, "2026-12", "2027-01").missingMonths, undefined);
  // Kỳ của tab: trọn năm → năm; khoảng khác → tháng của ngày Từ như bankPeriodOf cũ.
  assert.equal(bankPeriodOfRange("2026-01-01", "2026-12-31"), "2026");
  assert.equal(bankPeriodOfRange("2026-12-01", "2026-12-31"), "2026-12");
  assert.equal(bankPeriodOfRange("2026-03-15", "2026-05-02"), bankPeriodOf("2026-03-15"));
  assert.equal(bankPeriodOfRange("2026-01-01", "2026-06-30"), "2026-01");
});

const blankSheet = () => Object.fromEntries(SHEET05_COLUMNS.map((c) => [c, null])) as Sheet05Record;
function txn(id: string, date: string, matched = 0): BankTxnLike {
  return {
    id,
    code: `BNK-TEST-${id}`,
    date,
    direction: "IN",
    amount: 1_000_000,
    account: "TK thử",
    counterparty: null,
    content: null,
    reference: null,
    sheet: { ...blankSheet(), "Số đã khớp (auto)": matched },
  };
}

test("Bảng giao dịch / số đếm / hàng chờ của kỳ năm lấy cả 12 tháng; kỳ tháng chỉ tháng đó (như trước); ô số kỳ chênh lệch giữ cách đếm cũ", () => {
  const rows = [txn("1", "2026-01-03"), txn("2", "2026-06-10", 1_000_000), txn("3", "2026-12-31"), txn("4", "2027-01-01"), txn("5", "2025-12-31")];
  const year = filterBankRows(rows, { month: "2026", account: null, status: null });
  assert.deepEqual(year.map((r) => r.id), ["1", "2", "3"]);
  assert.deepEqual(filterBankRows(rows, { month: "2026-12", account: null, status: null }).map((r) => r.id), ["3"]);
  assert.deepEqual(filterBankRows(rows, { month: "2026", account: null, status: "MATCHED" }).map((r) => r.id), ["2"]);
  assert.deepEqual(reconQueue(year).map((r) => r.id), ["1", "3"]);
  const months = foRows({ dec: true, decClosing: 1 });
  const counts = reconCounts(year, months);
  assert.equal(counts.MATCHED, 1);
  assert.equal(counts.UNMATCHED, 2);
  // diffMonths đếm trên mọi tháng Bảng B — kỳ năm hay tháng đều cùng số.
  assert.equal(counts.diffMonths, reconCounts(filterBankRows(rows, { month: "2026-12", account: null, status: null }), months).diffMonths);
});

// ---------- Tổng quan ----------

const inv = (date: string, amountExVat: number, revenueType = "REVENUE"): DashInvoice => ({ issueDate: date, revenueRecognitionDate: null, amountExVat, vatRate: 0, revenueType, docUrl: "https://doc" });
const exp = (date: string, amountExVat: number): DashExpense => ({ date, amountExVat, hasContract: true, ccCode: "CC01", categoryId: null });
const NO_AGING = buildAging([], new Date("2026-12-31T00:00:00Z"));
type Input = Parameters<typeof buildDashboard>[0];
const dash = (extra: Partial<Input>) =>
  buildDashboard({ from: "2026-01-01", to: "2026-12-31", today: "2027-01-01", scoped: false, invoices: [], expenses: [], bankRows: [], ar: NO_AGING, ap: NO_AGING, bankTxns: [], docExpenses: [], ...extra });

test("Tổng quan: trọn năm → year + biểu đồ 12 tháng; 1 tháng → biểu đồ 3 tháng như trước", () => {
  const year = dashboardRange("2026-01-01", "2026-12-31");
  assert.equal(dashboardYearOf(year), "2026");
  assert.deepEqual(dashboardChartMonthsOf(year), yearMonths("2026"));
  const dec = dashboardRange("2026-12-01", "2026-12-31");
  assert.equal(dashboardYearOf(dec), null);
  assert.deepEqual(dashboardChartMonthsOf(dec), ["2026-10", "2026-11", "2026-12"]);
  // Khoảng 12 tháng không trọn năm → không phải kỳ năm.
  assert.equal(dashboardYearOf(dashboardRange("2026-02-01", "2027-01-31")), null);
});

test("AC2 / AC3: Tổng quan cả năm — Doanh thu = P&L cùng năm = tổng 12 tháng; Tiền vào / ra = tab Ngân hàng cả năm", () => {
  const invoices = yearMonths("2026").map((m, i) => inv(`${m}-10`, (i + 1) * 10 * M));
  invoices.push(inv("2026-03-11", 7 * M, "DEPOSIT"), inv("2027-01-02", 99 * M));
  const expenses = yearMonths("2026").map((m) => exp(`${m}-12`, 3 * M));
  const rows = foRows({ dec: true, decClosing: 0 });
  const v = dash({ invoices, expenses, bankRows: rows });
  const report = buildPnlReport({
    period: parsePeriodKey("2026")!,
    filters: EMPTY_FILTERS,
    invoices: invoices.filter((i) => inRevenuePeriod({ revenueRecognitionDate: null, issueDate: i.issueDate }, "2026-01-01", "2026-12-31")),
    expenses,
    plan: [],
  });
  const revenueRow = report.rows.find((r) => r.key === "REVENUE")!.actual;
  assert.equal(v.year, "2026");
  assert.equal(v.revenue, 780 * M);
  assert.equal(revenueRow.t === "num" ? revenueRow.v : NaN, v.revenue);
  const bankTab = bankYearSummary(rows, "2026", "2027-01");
  assert.equal(v.bank.moneyIn, bankTab.moneyIn);
  assert.equal(v.bank.totalOut, bankTab.totalOut);
  assert.equal(v.bank.opening, bankTab.opening);
  assert.equal(v.bank.closing, bankTab.closing);
  assert.equal(v.chart.length, 12);
  assert.equal(v.chart.reduce((s, c) => s + (c.moneyIn ?? 0), 0), v.bank.moneyIn);
  assert.deepEqual(v.missing, { bank: [], revenue: [], expense: [] });
});

test("Tổng quan cả năm: tháng thiếu dữ liệu → cột biểu đồ null (để trống, không vẽ 0) + ghi chú đúng nguồn", () => {
  const v = dash({
    invoices: [inv("2026-01-10", 10 * M), inv("2026-02-10", 10 * M)],
    expenses: [exp("2026-01-12", 1 * M)],
    bankRows: foRows(),
  });
  assert.deepEqual(v.chart.at(-1), { month: "2026-12", moneyIn: null, totalOut: null });
  assert.deepEqual(v.chart[0], { month: "2026-01", moneyIn: 10 * M, totalOut: 4_100_000 });
  assert.deepEqual(v.missing.bank, ["2026-12"]);
  assert.equal(v.missing.revenue.length, 10);
  assert.equal(v.missing.expense.length, 11);
  // Năm đang chạy: tháng chưa tới trống trên biểu đồ nhưng không bị ghi là thiếu.
  const cur = dash({ from: "2027-01-01", to: "2027-12-31", today: "2027-01-01", bankRows: buildSheet06B([statement("2027-01", 1 * M)], []) });
  assert.equal(cur.year, "2027");
  assert.equal(cur.chart.length, 12);
  assert.deepEqual(cur.chart[0], { month: "2027-01", moneyIn: 0, totalOut: 0 });
  assert.ok(cur.chart.slice(1).every((c) => c.moneyIn === null && c.totalOut === null));
  assert.deepEqual(cur.missing, { bank: [], revenue: ["2027-01"], expense: ["2027-01"] });
});

test("AC5: Tổng quan 1 tháng — biểu đồ 3 tháng, tháng không có giao dịch vẫn là 0 như trước, không ghi chú thiếu", () => {
  const v = dash({ from: "2026-12-01", to: "2026-12-31", today: "2026-12-30", bankRows: buildSheet06B([statement("2026-12", 5 * M)], []) });
  assert.equal(v.year, null);
  assert.deepEqual(v.chart, [
    { month: "2026-10", moneyIn: 0, totalOut: 0 },
    { month: "2026-11", moneyIn: 0, totalOut: 0 },
    { month: "2026-12", moneyIn: 0, totalOut: 0 },
  ]);
  assert.deepEqual(v.missing, { bank: [], revenue: [], expense: [] });
});

// ---------- Nối dây giao diện ----------

test("AC1 / AC6: ô kỳ 4 màn có Cả năm; tab Ngân hàng + file xuất Giao dịch đọc kỳ theo Từ–Đến (bankPeriodOfRange)", () => {
  const frame = read("src/components/finance/finance-frame.tsx");
  // Tổng quan (PeriodMonthSelect), Hóa đơn / Khoản chi (nút chọn nhanh của ô ngày), Ngân hàng (ô Kỳ).
  assert.equal((frame.match(/t\("caNam"/g) ?? []).length, 3);
  assert.match(frame, /yearPeriodOptions\(thisMonth, year\)/);
  assert.match(frame, /yearPeriodOptions\(thisMonth\)\.map/);
  assert.match(frame, /bankFilters\.years\.map/);
  const queries = read("src/lib/finance/finance-v63-queries.ts");
  assert.match(queries, /loadBankRowsFor[\s\S]*?bankPeriodOfRange\(f\.from, f\.to\)/);
  assert.match(queries, /loadBankTabView[\s\S]*?bankPeriodOfRange\(f\.from, f\.to\)/);
  assert.doesNotMatch(queries, /bankPeriodOf\(f\.from\)/);
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /bankPeriodOfRange\(filters\.from, filters\.to\)/);
  // CEO Command Center vẫn dùng hàm kỳ tháng cũ.
  assert.match(read("src/lib/finance/finance-queries.ts"), /bankPeriodSummary\(await loadBankMonthRows\(\), month\)/);
});
