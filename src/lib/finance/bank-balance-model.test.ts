import { test } from "node:test";
import assert from "node:assert/strict";
import { bankBalanceOf, bankFlowsByMonth } from "./bank-balance-model";
import { buildSheet06B } from "./bank-sheet06-model";

// OGS-401 (Anna chốt 30/12 12:42): số dư NH = đầu kỳ (Opening FO, Bảng B sheet 06) + vào − ra; dùng chung Tổng quan + tab Ngân hàng (OGS-404).

const M = 1_000_000;
const rows = buildSheet06B(
  [
    { month: "2026-10", opening: 100 * M, totalCredit: null, totalDebit: null, closing: null },
    { month: "2026-12", opening: 250 * M, totalCredit: null, totalDebit: null, closing: 530 * M },
  ],
  [
    { date: "2026-10-05", moneyIn: 50 * M, moneyOut: 0, fee: 0, feeVat: 0 },
    { date: "2026-11-05", moneyIn: 0, moneyOut: 20 * M, fee: 1 * M, feeVat: 100_000 },
    { date: "2026-12-02", moneyIn: 900 * M, moneyOut: 0, fee: 0, feeVat: 0 },
    { date: "2026-12-20", moneyIn: 0, moneyOut: 600 * M, fee: 18 * M, feeVat: 2 * M },
  ],
);

test("1 tháng: đầu kỳ X (Opening FO) + vào Y − ra Z (Money Out + Phí + VAT phí) = cuối kỳ", () => {
  const b = bankBalanceOf(rows, "2026-12");
  assert.deepEqual(b, {
    fromMonth: "2026-12",
    toMonth: "2026-12",
    opening: 250 * M,
    moneyIn: 900 * M,
    moneyOut: 600 * M,
    fees: 20 * M,
    totalOut: 620 * M,
    closing: 530 * M,
    hasActivity: true,
  });
  // Cùng số "Closing tính lại" của Bảng B (tab Đối soát).
  assert.equal(b.closing, rows.find((r) => r.month === "2026-12")!.record["Closing tính lại"]);
});

test("Tháng chưa có Opening từ FO → đầu kỳ / cuối kỳ null; KHÔNG cộng dồn, không lấy cuối tháng trước bù", () => {
  const b = bankBalanceOf(rows, "2026-11");
  assert.equal(b.opening, null);
  assert.equal(b.closing, null);
  assert.equal(b.totalOut, 21_100_000);
  assert.equal(b.hasActivity, true);
  const none = bankBalanceOf(rows, "2027-01");
  assert.deepEqual([none.opening, none.closing, none.moneyIn, none.totalOut, none.hasActivity], [null, null, 0, 0, false]);
});

test("Kỳ nhiều tháng: đầu kỳ = Opening tháng ĐẦU kỳ, vào / ra cộng mọi tháng", () => {
  const b = bankBalanceOf(rows, "2026-10", "2026-12");
  assert.equal(b.opening, 100 * M);
  assert.equal(b.moneyIn, 950 * M);
  assert.equal(b.totalOut, 20 * M + 1_100_000 + 620 * M);
  assert.equal(b.closing, 100 * M + 950 * M - (641_100_000));
  assert.equal(bankBalanceOf(rows, "2026-11", "2026-12").closing, null);
});

test("Tiền vào / ra từng tháng cho biểu đồ (tháng không có giao dịch → 0)", () => {
  assert.deepEqual(bankFlowsByMonth(rows, ["2026-11", "2026-12", "2027-01"]), [
    { month: "2026-11", moneyIn: 0, totalOut: 21_100_000 },
    { month: "2026-12", moneyIn: 900 * M, totalOut: 620 * M },
    { month: "2027-01", moneyIn: 0, totalOut: 0 },
  ]);
});
