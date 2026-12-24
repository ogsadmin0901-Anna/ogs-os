import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bankBalanceAt,
  buildDashboard,
  dashboardMonths,
  dashboardPeriod,
  outstandingOf,
  payableOf,
  pnlByMonth,
  receivableOf,
  revenueOfMonth,
  type DashExpense,
  type DashInvoice,
} from "./finance-dashboard-model";
import { PNL_ROW_KEYS } from "./pnl-model";

// OGS-201: Dashboard /finance V6.3 — 4 thẻ + P&L 3 tháng (dữ liệu giả).

const M = 1_000_000;
const inv = (issueDate: string | null, amountExVat: number, revenueType = "REVENUE"): DashInvoice => ({ issueDate, amountExVat, revenueType });
const exp = (date: string, amountExVat: number, hasContract = true, ccCode: string | null = "CC01", categoryId: string | null = null): DashExpense => ({
  date,
  amountExVat,
  hasContract,
  ccCode,
  categoryId,
});
const dash = (to: string, invoices: DashInvoice[], extra: Partial<Parameters<typeof buildDashboard>[0]> = {}) =>
  buildDashboard({ to, scoped: false, invoices, expenses: [], receivables: [], payables: [], bank: [], ...extra });

test("AC1: tháng có REVENUE 100.000.000, DEPOSIT 50.000.000, COLLECTION_3388 30.000.000 → Doanh thu ghi nhận 100.000.000", () => {
  const invoices = [inv("2026-12-05", 100 * M, "REVENUE"), inv("2026-12-10", 50 * M, "DEPOSIT"), inv("2026-12-20", 30 * M, "COLLECTION_3388")];
  assert.equal(revenueOfMonth(invoices, "2026-12"), 100 * M);
  const view = dash("2026-12-31", invoices);
  assert.equal(view.month, "2026-12");
  assert.equal(view.revenueMonth, 100_000_000);
  assert.equal(view.empty, false);
  assert.equal(dash("2026-12-31", [], { scoped: true }).empty, true);
  assert.equal(dash("2026-12-31", [], { receivables: [{ amountExVat: 1, vatRate: 0, received: 1 }] }).empty, false);
});

test("Thẻ Doanh thu = TRỌN tháng chứa ngày To (kể cả sau To, khớp tab P&L); hóa đơn chưa có ngày không tính", () => {
  const invoices = [inv("2026-11-30", 7 * M), inv("2026-12-01", 3 * M), inv("2026-12-28", 4 * M), inv(null, 9 * M)];
  assert.equal(dash("2026-12-15", invoices).revenueMonth, 7 * M);
  assert.equal(dash("2026-11-15", invoices).revenueMonth, 7 * M);
  // Cột tháng cuối của bảng P&L = thẻ Doanh thu (cùng trọn tháng).
  const v = dash("2026-12-15", invoices);
  const rev = v.pnl.rows.find((r) => r.key === "REVENUE")!.cells.at(-1)!;
  assert.deepEqual(rev, { t: "num", v: 7 * M });
});

test("Khoảng đọc DB của thẻ Doanh thu + P&L: đầu tháng đầu → cuối tháng chứa To", () => {
  assert.deepEqual(dashboardPeriod("2026-12-15"), { from: "2026-10-01", to: "2026-12-31" });
  assert.deepEqual(dashboardPeriod("2027-02-03"), { from: "2026-12-01", to: "2027-02-28" });
});

test("Số dư ngân hàng = vào − ra tới ngày To", () => {
  const bank = [
    { date: "2026-12-01", direction: "IN", amount: 500 * M },
    { date: "2026-12-02", direction: "OUT", amount: 120 * M },
    { date: "2027-01-02", direction: "IN", amount: 999 * M },
  ];
  assert.equal(bankBalanceAt(bank, "2026-12-31"), 380 * M);
  assert.equal(bankBalanceAt(bank, "2026-11-30"), 0);
});

test("Phải thu (AR): Σ còn phải thu (gồm VAT − đã về OGS tới To) của hóa đơn Doanh thu; thu thừa không trừ vào hóa đơn khác", () => {
  const a = { amountExVat: 100 * M, vatRate: 10, received: 40 * M };
  assert.equal(outstandingOf(a), 70 * M);
  const over = { amountExVat: 10 * M, vatRate: 10, received: 20 * M };
  const paid = { amountExVat: 10 * M, vatRate: 0, received: 10 * M };
  assert.equal(receivableOf([a, over, paid]), 70 * M);
  assert.equal(dash("2026-12-31", [], { receivables: [a, over] }).receivable, 70 * M);
});

test("Phải trả (AP): Σ tiền gồm VAT của các khoản chi chưa trả (DB đã lọc)", () => {
  assert.equal(payableOf([{ amountExVat: 10 * M, vatRate: 10 }, { amountExVat: 30 * M, vatRate: 10 }]), 11 * M + 33 * M);
  assert.equal(dash("2026-12-31", [], { payables: [{ amountExVat: 10 * M, vatRate: 8 }] }).payable, 10_800_000);
});

test("P&L 3 tháng gần nhất: cùng dòng / thứ tự / cách tính tab P&L (OGS-250 sheet 08), số thực tế từng tháng", () => {
  assert.deepEqual(dashboardMonths("2027-01-15"), ["2026-11", "2026-12", "2027-01"]);
  const invoices = [inv("2026-11-03", 100 * M), inv("2026-12-03", 200 * M), inv("2026-12-04", 50 * M, "DEPOSIT")];
  const expenses = [
    exp("2026-12-05", 40 * M),
    exp("2027-01-05", 5 * M, false, "CC02", "fincat_sales"),
    exp("2027-01-06", 1 * M, false, "CC09"),
    exp("2027-01-07", 2 * M, false, null),
    exp("2027-01-08", 3 * M, false, "CC03", "fincat_payroll"),
  ];
  const pnl = pnlByMonth(dashboardMonths("2027-01-15"), invoices, expenses);
  assert.deepEqual(pnl.rows.map((r) => r.key), [...PNL_ROW_KEYS]);
  const row = (key: string) => pnl.rows.find((r) => r.key === key)!.cells.map((c) => (c.t === "num" ? c.v : c.t));
  assert.deepEqual(row("REVENUE"), [100 * M, 200 * M, 0]);
  assert.deepEqual(row("COGS"), [0, 40 * M, 0]);
  assert.deepEqual(row("GROSS"), [100 * M, 160 * M, 0]);
  assert.deepEqual(row("STAFF"), [0, 0, 3 * M]);
  assert.deepEqual(row("SALES"), [0, 0, 5 * M]);
  assert.deepEqual(row("GA"), [0, 0, 3 * M]); // khoản chi cũ không HĐ (có / thiếu CC) → G&A
  assert.deepEqual(row("EBITDA"), [100 * M, 160 * M, -11 * M]);
  assert.deepEqual(row("PBT"), [100 * M, 160 * M, -11 * M]);
  assert.deepEqual(row("NPAT"), [100 * M, 160 * M, -11 * M]);
});
