import { test } from "node:test";
import assert from "node:assert/strict";
import { capitalByMonth, capitalSummaryOf, isCapitalCategory, isCapitalTxn } from "./capital-model";

// OGS-449 (bổ sung Anna 02/01/2027): Vốn góp = giao dịch NH "Góp vốn" chiều Vào; lũy kế tới cuối kỳ + phát sinh trong kỳ.

const M = 1_000_000;
const txn = (code: string, date: string, amount: number, cashflowCategory: string | null = "Góp vốn", direction = "IN") => ({
  id: code,
  code,
  date,
  amount,
  direction,
  cashflowCategory,
  counterparty: null,
  content: null,
});

test("Nhận diện Góp vốn: so không dấu, bỏ ký tự đặc biệt; chỉ chiều Vào", () => {
  assert.equal(isCapitalCategory("Góp vốn"), true);
  assert.equal(isCapitalCategory("GOP VON"), true);
  assert.equal(isCapitalCategory("Góp vốn".normalize("NFD")), true);
  assert.equal(isCapitalCategory("Thu tiền khách hàng"), false);
  assert.equal(isCapitalCategory(null), false);
  assert.equal(isCapitalTxn({ cashflowCategory: "Góp vốn", direction: "OUT" }), false);
});

test("Lũy kế tới cuối kỳ + phát sinh trong kỳ; đợt sau cuối kỳ không tính; sắp theo ngày", () => {
  const rows = [txn("B3", "2026-04-07", 390 * M), txn("B1", "2026-01-21", 10 * M), txn("B2", "2026-03-30", 50 * M), txn("B9", "2026-05-01", 7 * M, "Khác")];
  const s = capitalSummaryOf(rows, "2026-03-01", "2026-03-31");
  assert.deepEqual([s.total, s.count, s.inPeriod, s.periodCount], [60 * M, 2, 50 * M, 1]);
  assert.deepEqual(s.rows.map((r) => r.code), ["B1", "B2"]);
  assert.deepEqual([...capitalByMonth(rows)], [["2026-04", 390 * M], ["2026-01", 10 * M], ["2026-03", 50 * M]]);
  assert.equal(capitalSummaryOf([], "2026-01-01", "2026-12-31").total, 0);
});
