import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bankBalanceAt,
  buildDashboard,
  dashboardMonths,
  outstandingAt,
  payableAt,
  pnlByMonth,
  receivableAt,
  revenueOfMonth,
  type DashExpense,
  type DashInvoice,
} from "./finance-dashboard-model";

// OGS-201: Dashboard /finance V6.3 — 4 thẻ + P&L 3 tháng (dữ liệu giả).

const M = 1_000_000;
const inv = (issueDate: string | null, amountExVat: number, revenueType = "REVENUE", legs: DashInvoice["legs"] = [], vatRate = 10): DashInvoice => ({
  issueDate,
  amountExVat,
  vatRate,
  revenueType,
  legs,
});
const exp = (date: string, amountExVat: number, paidDate: string | null = null, hasContract = true, ccCode: string | null = "CC01"): DashExpense => ({
  date,
  amountExVat,
  vatRate: 10,
  paidDate,
  hasContract,
  ccCode,
});

test("AC1: tháng có REVENUE 100.000.000, DEPOSIT 50.000.000, COLLECTION_3388 30.000.000 → Doanh thu ghi nhận 100.000.000", () => {
  const invoices = [inv("2026-12-05", 100 * M, "REVENUE"), inv("2026-12-10", 50 * M, "DEPOSIT"), inv("2026-12-20", 30 * M, "COLLECTION_3388")];
  assert.equal(revenueOfMonth(invoices, "2026-12"), 100 * M);
  const view = buildDashboard({ to: "2026-12-31", scoped: false, invoices, expenses: [], bank: [] });
  assert.equal(view.month, "2026-12");
  assert.equal(view.revenueMonth, 100_000_000);
  assert.equal(view.empty, false);
  assert.equal(buildDashboard({ to: "2026-12-31", scoped: true, invoices: [], expenses: [], bank: [] }).empty, true);
});

test("Thẻ Doanh thu = tháng chứa ngày To (không phải cả khoảng From–To); hóa đơn chưa có ngày không tính", () => {
  const invoices = [inv("2026-11-30", 7 * M), inv("2026-12-01", 3 * M), inv(null, 9 * M)];
  assert.equal(buildDashboard({ to: "2026-12-15", scoped: false, invoices, expenses: [], bank: [] }).revenueMonth, 3 * M);
  assert.equal(buildDashboard({ to: "2026-11-15", scoped: false, invoices, expenses: [], bank: [] }).revenueMonth, 7 * M);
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

test("Phải thu (AR): hóa đơn Doanh thu chưa thu đủ tới ngày To (gồm VAT − chặng về OGS có nối NH chiều Vào, ngày ≤ To)", () => {
  const a = inv("2026-12-01", 100 * M, "REVENUE", [
    { route: "CLIENT_OGS", amount: 40 * M, bankDirection: "IN", date: "2026-12-10" },
    { route: "CLIENT_OGS", amount: 70 * M, bankDirection: "IN", date: "2027-01-05" },
    { route: "CLIENT_PARTNER", amount: 10 * M, bankDirection: null, date: "2026-12-11" },
  ]);
  assert.equal(outstandingAt(a, "2026-12-31"), 110 * M - 40 * M);
  assert.equal(outstandingAt(a, "2027-01-31"), 0);
  const deposit = inv("2026-12-01", 50 * M, "DEPOSIT");
  const later = inv("2027-01-01", 10 * M);
  assert.equal(receivableAt([a, deposit, later], "2026-12-31"), 70 * M);
  // Thu thừa (âm) không trừ vào số phải thu của hóa đơn khác.
  const over = inv("2026-12-01", 10 * M, "REVENUE", [{ route: "CLIENT_OGS", amount: 20 * M, bankDirection: "IN", date: "2026-12-02" }]);
  assert.equal(receivableAt([a, over], "2026-12-31"), 70 * M);
});

test("Phải trả (AP): khoản chi tới ngày To chưa trả (chưa nối NH chiều Ra, hoặc trả sau To), gồm VAT", () => {
  const expenses = [exp("2026-12-01", 10 * M), exp("2026-12-02", 20 * M, "2026-12-03"), exp("2026-12-04", 30 * M, "2027-01-02"), exp("2027-01-01", 99 * M)];
  assert.equal(payableAt(expenses, "2026-12-31"), 11 * M + 33 * M);
});

test("P&L 3 tháng gần nhất: cùng dòng / cách tính tab P&L, số thực tế từng tháng", () => {
  assert.deepEqual(dashboardMonths("2027-01-15"), ["2026-11", "2026-12", "2027-01"]);
  const invoices = [inv("2026-11-03", 100 * M), inv("2026-12-03", 200 * M), inv("2026-12-04", 50 * M, "DEPOSIT")];
  const expenses = [exp("2026-12-05", 40 * M), exp("2027-01-05", 5 * M, null, false, "CC02"), exp("2027-01-06", 1 * M, null, false, "CC09"), exp("2027-01-07", 2 * M, null, false, null)];
  const pnl = pnlByMonth(dashboardMonths("2027-01-15"), invoices, expenses);
  const row = (key: string) => pnl.rows.find((r) => r.key === key)!.cells.map((c) => (c.t === "num" ? c.v : c.t));
  assert.deepEqual(row("REVENUE"), [100 * M, 200 * M, 0]);
  assert.deepEqual(row("COGS"), [0, 40 * M, 0]);
  assert.deepEqual(row("GROSS"), [100 * M, 160 * M, 0]);
  assert.deepEqual(row("CC:CC02"), [0, 0, 5 * M]);
  assert.deepEqual(row("CC:CC09"), [0, 0, 1 * M]);
  assert.deepEqual(row("UNCLASSIFIED"), [0, 0, 2 * M]);
  assert.deepEqual(row("PROFIT"), [100 * M, 160 * M, -8 * M]);
  // CC lạ nằm trước "Chưa phân loại", "Lợi nhuận" cuối.
  const keys = pnl.rows.map((r) => r.key);
  assert.ok(keys.indexOf("CC:CC09") < keys.indexOf("UNCLASSIFIED"));
  assert.equal(keys[keys.length - 1], "PROFIT");
});
