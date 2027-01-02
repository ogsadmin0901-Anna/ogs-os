import { test } from "node:test";
import assert from "node:assert/strict";
import { bankBalanceOf, bankFlowsByMonth, carriedOpeningOf, firstOpeningMonthOf } from "./bank-balance-model";
import { buildSheet06B } from "./bank-sheet06-model";

// OGS-401: số dư NH = đầu kỳ + vào − ra; dùng chung Tổng quan + tab Ngân hàng (OGS-404). OGS-449 (Anna 02/01/2027): đầu kỳ = cuối kỳ trước
// trên OS; chỉ kỳ đầu tiên (tháng sớm nhất có Opening ở Bảng B sheet 06) lấy Opening từ FO.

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

test("1 tháng, kỳ đầu tiên (tháng sớm nhất có Opening FO): đầu kỳ X (Opening FO) + vào Y − ra Z (Money Out + Phí + VAT phí) = cuối kỳ", () => {
  const b = bankBalanceOf(rows, "2026-10");
  assert.deepEqual(b, {
    fromMonth: "2026-10",
    toMonth: "2026-10",
    opening: 100 * M,
    openingSource: "FO",
    moneyIn: 50 * M,
    moneyOut: 0,
    fees: 0,
    totalOut: 0,
    closing: 150 * M,
    hasActivity: true,
  });
  // Cùng số "Closing tính lại" của Bảng B (tab Đối soát) ở kỳ đầu tiên.
  assert.equal(b.closing, rows.find((r) => r.month === "2026-10")!.record["Closing tính lại"]);
});

test("OGS-449: tháng sau kỳ đầu → đầu kỳ = cuối kỳ trước trên OS (kể cả tháng chưa có Opening FO; Opening FO của tháng sau bị bỏ qua)", () => {
  const nov = bankBalanceOf(rows, "2026-11");
  assert.equal(nov.opening, 150 * M);
  assert.equal(nov.openingSource, "CARRIED");
  assert.equal(nov.totalOut, 21_100_000);
  assert.equal(nov.closing, 150 * M - 21_100_000);
  const dec = bankBalanceOf(rows, "2026-12");
  assert.equal(dec.opening, nov.closing); // không lấy Opening FO 250 của tháng 12
  assert.equal(dec.closing, nov.closing! + 900 * M - 620 * M);
  // Tháng sau cùng, không có giao dịch / dòng Bảng B: đầu kỳ = cuối tháng 12, không còn báo thiếu Opening.
  const jan = bankBalanceOf(rows, "2027-01");
  assert.deepEqual([jan.opening, jan.closing, jan.moneyIn, jan.totalOut, jan.hasActivity, jan.openingSource], [dec.closing, dec.closing, 0, 0, false, "CARRIED"]);
});

test("Chưa có Opening FO nào / tháng trước kỳ đầu → đầu kỳ / cuối kỳ null", () => {
  assert.equal(bankBalanceOf(rows, "2026-09").opening, null);
  assert.equal(bankBalanceOf(rows, "2026-09").openingSource, null);
  const none = bankBalanceOf(buildSheet06B([], [{ date: "2026-12-02", moneyIn: 900 * M, moneyOut: 0, fee: 0, feeVat: 0 }]), "2026-12");
  assert.deepEqual([none.opening, none.closing, none.moneyIn], [null, null, 900 * M]);
});

test("Kỳ nhiều tháng: đầu kỳ = số dư đầu tháng ĐẦU kỳ, vào / ra cộng mọi tháng; cuối kỳ cả năm = cuối tháng cuối", () => {
  const b = bankBalanceOf(rows, "2026-10", "2026-12");
  assert.equal(b.opening, 100 * M);
  assert.equal(b.moneyIn, 950 * M);
  assert.equal(b.totalOut, 20 * M + 1_100_000 + 620 * M);
  assert.equal(b.closing, 100 * M + 950 * M - 641_100_000);
  assert.equal(b.closing, bankBalanceOf(rows, "2026-12").closing);
  assert.equal(bankBalanceOf(rows, "2026-11", "2026-12").closing, b.closing);
  assert.equal(carriedOpeningOf(rows, "2027-01").opening, b.closing);
  assert.equal(firstOpeningMonthOf(rows), "2026-10");
});

test("Tiền vào / ra từng tháng cho biểu đồ (tháng không có giao dịch → 0)", () => {
  assert.deepEqual(bankFlowsByMonth(rows, ["2026-11", "2026-12", "2027-01"]), [
    { month: "2026-11", moneyIn: 0, totalOut: 21_100_000 },
    { month: "2026-12", moneyIn: 900 * M, totalOut: 620 * M },
    { month: "2027-01", moneyIn: 0, totalOut: 0 },
  ]);
});
