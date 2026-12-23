// node:test — chạy: npx tsx --test src/lib/ceo/ceo-goal-cards-model.test.ts
// OGS-188: 4 thẻ năm 2027 + Insight nổi bật của tab Mục tiêu kinh doanh (AC2–AC6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  badgeTone,
  buildYearGoals,
  CEO_GOALS_YEAR,
  formatOneDecimal,
  monthlyAverage,
  pickYearGoal,
  pointsToMoney,
  ratioBadge,
  ratioProgress,
  revenueBadge,
  revenueProgress,
  type YearGoalRow,
  type YearGoalsInput,
} from "@/lib/ceo/ceo-goal-cards-model";

const goal = (source: string, periodStart: string | null, periodEnd: string | null, updated: string, id = source) => ({
  id,
  source: source as "FINANCE_REVENUE",
  periodStart,
  periodEnd,
  updatedAt: new Date(updated),
});

test("AC2: chọn mục tiêu theo năm đang xem (2027), không theo 'kỳ chứa hôm nay' — hôm nay còn 2026 vẫn thấy mục tiêu 2027", () => {
  const goals = [goal("FINANCE_REVENUE", "2027-01-01", "2027-12-31", "2026-12-19T00:00:00Z", "g2027")];
  assert.equal(pickYearGoal(goals, "FINANCE_REVENUE", 2027)?.id, "g2027");
  assert.equal(pickYearGoal(goals, "FINANCE_REVENUE", 2026), null);
  assert.equal(pickYearGoal(goals, "SELLING_COST_RATIO", 2027), null);
});

test("chọn mục tiêu: kỳ trọn năm thắng kỳ ngắn hơn; cùng loại → sửa gần nhất; kỳ tràn năm / thiếu kỳ không tính", () => {
  const goals = [
    goal("FINANCE_REVENUE", "2027-01-01", "2027-06-30", "2026-12-21T00:00:00Z", "half"),
    goal("FINANCE_REVENUE", "2027-01-01", "2027-12-31", "2026-12-01T00:00:00Z", "old"),
    goal("FINANCE_REVENUE", "2027-01-01", "2027-12-31", "2026-12-10T00:00:00Z", "new"),
    goal("FINANCE_REVENUE", "2026-07-01", "2027-06-30", "2026-12-22T00:00:00Z", "cross"),
    goal("FINANCE_REVENUE", null, null, "2026-12-22T00:00:00Z", "noperiod"),
  ];
  assert.equal(pickYearGoal(goals, "FINANCE_REVENUE", 2027)?.id, "new");
  assert.equal(pickYearGoal(goals.slice(0, 1), "FINANCE_REVENUE", 2027)?.id, "half");
  assert.equal(pickYearGoal(goals.slice(3), "FINANCE_REVENUE", 2027), null);
});

test("AC3: nhãn — chi phí bán hàng 45% (≤40%) = cam 'Giảm 5 điểm'; lợi nhuận 26% (≥30%) = đỏ 'Tăng 4 điểm'; doanh thu 10 tỷ → 17 tỷ = cam '+70%'", () => {
  const cost = ratioBadge("LOWER_BETTER", 40, 45);
  assert.deepEqual(cost, { kind: "reduce", points: 5 });
  assert.equal(badgeTone(cost), "orange");
  const profit = ratioBadge("HIGHER_BETTER", 30, 26);
  assert.deepEqual(profit, { kind: "raise", points: 4 });
  assert.equal(badgeTone(profit), "red");
  const revenue = revenueBadge(17_000_000_000, 10_000_000_000);
  assert.deepEqual(revenue, { kind: "growth", pct: 70 });
  assert.equal(badgeTone(revenue), "orange");
});

test("nhãn Đạt (xanh) — không có ngưỡng 5 điểm; làm tròn 1 chữ số lẻ", () => {
  assert.deepEqual(ratioBadge("LOWER_BETTER", 40, 40), { kind: "achieved" });
  assert.deepEqual(ratioBadge("LOWER_BETTER", 25, 20), { kind: "achieved" });
  assert.deepEqual(ratioBadge("HIGHER_BETTER", 30, 31), { kind: "achieved" });
  assert.deepEqual(ratioBadge("LOWER_BETTER", 40, 40.5), { kind: "reduce", points: 0.5 });
  assert.deepEqual(ratioBadge("HIGHER_BETTER", 30, 29.96), { kind: "achieved" }, "lệch 0,04 điểm làm tròn về 0 → Đạt");
  assert.equal(badgeTone({ kind: "achieved" }), "green");
  assert.deepEqual(revenueBadge(17_000_000_000, 12_000_000_000), { kind: "growth", pct: 41.7 });
});

test("AC4 + mục 9: chưa nhập ước tính → 'Chưa có' xám, không tính Đạt; doanh thu ước tính 0 = Chưa có; ≥ mục tiêu = Đạt; số 0 thật của tỷ lệ vẫn tính", () => {
  assert.deepEqual(ratioBadge("LOWER_BETTER", 40, null), { kind: "missing" });
  assert.equal(badgeTone({ kind: "missing" }), "gray");
  assert.deepEqual(revenueBadge(17_000_000_000, null), { kind: "missing" });
  assert.deepEqual(revenueBadge(17_000_000_000, 0), { kind: "missing" });
  assert.deepEqual(revenueBadge(17_000_000_000, 17_000_000_000), { kind: "achieved" });
  assert.deepEqual(revenueBadge(17_000_000_000, 18_000_000_000), { kind: "achieved" });
  assert.deepEqual(ratioBadge("LOWER_BETTER", 40, 0), { kind: "achieved" });
  assert.deepEqual(ratioBadge("HIGHER_BETTER", 30, 0), { kind: "raise", points: 30 });
});

test("thanh tiến độ: doanh thu so mục tiêu; tỷ lệ trên thang 0–100%; vạch ở mục tiêu; chưa có ước tính → thanh trống", () => {
  assert.deepEqual(revenueProgress(20, 10), { ratio: 0.5, target: 1 });
  assert.deepEqual(revenueProgress(10, 20), { ratio: 1, target: 0.5 });
  assert.equal(revenueProgress(17, null).ratio, 0);
  assert.equal(revenueProgress(17, 0).ratio, 0);
  assert.deepEqual(ratioProgress(40, 45), { ratio: 0.45, target: 0.4 });
  assert.deepEqual(ratioProgress(30, null), { ratio: 0, target: 0.3 });
  assert.equal(ratioProgress(30, 150).ratio, 1);
});

test("AC5: quy tiền — 5 điểm × 17 tỷ = 850.000.000; bình quân tháng 17 tỷ ÷ 12 = 1.416.666.667 (làm tròn đến đồng)", () => {
  assert.equal(pointsToMoney(5, 17_000_000_000), 850_000_000);
  assert.equal(pointsToMoney(4, 17_000_000_000), 680_000_000);
  assert.equal(monthlyAverage(17_000_000_000), 1_416_666_667);
});

const row = (id: string, direction: YearGoalRow["direction"], unit: YearGoalRow["unit"], target: number | null, est: number | null): YearGoalRow => ({
  id,
  unit,
  direction,
  target,
  priorYearEstimate: est,
});

const mockupInput = (canViewMoney: boolean): YearGoalsInput => ({
  year: CEO_GOALS_YEAR,
  goals: {
    revenue: row("rev", "HIGHER_BETTER", "VND", 17_000_000_000, 10_000_000_000),
    sellingCost: row("sell", "LOWER_BETTER", "PERCENT", 40, 45),
    staffCost: row("staff", "LOWER_BETTER", "PERCENT", 25, 20),
    profit: row("profit", "HIGHER_BETTER", "PERCENT", 30, 26),
  },
  recordedRevenue: canViewMoney ? 120_000_000 : null,
  canViewMoney,
});

test("AC5: insight chỉ cho thẻ lệch, số khớp thẻ (thẻ Đạt không sinh dòng)", () => {
  const data = buildYearGoals(mockupInput(true));
  assert.deepEqual(
    data.cards.map((c) => [c.key, c.badge?.kind, c.target]),
    [
      ["revenue", "growth", 17_000_000_000],
      ["sellingCost", "reduce", 40],
      ["staffCost", "achieved", 25],
      ["profit", "raise", 30],
    ],
  );
  assert.equal(data.cards[0].recorded, 120_000_000);
  assert.deepEqual(
    data.insights.map((i) => [i.key, i.tone, i.points, i.amount, i.goalId]),
    [
      ["revenue", "orange", null, 1_416_666_667, "rev"],
      ["sellingCost", "orange", 5, 850_000_000, "sell"],
      ["profit", "red", 4, 680_000_000, "profit"],
    ],
  );
});

test("AC6: không có finance.view → không có số tiền nào trong dữ liệu; nhãn % vẫn có", () => {
  const data = buildYearGoals(mockupInput(false));
  const rev = data.cards[0];
  assert.equal(rev.moneyHidden, true);
  assert.equal(rev.target, null);
  assert.equal(rev.estimate, null);
  assert.equal(rev.recorded, null);
  assert.deepEqual(rev.badge, { kind: "growth", pct: 70 });
  assert.equal(data.cards[1].target, 40, "tỷ lệ % vẫn hiện");
  assert.equal(data.cards[1].estimate, 45);
  assert.ok(data.insights.length === 3 && data.insights.every((i) => i.amount === null && i.moneyHidden));
  assert.doesNotMatch(JSON.stringify(data), /17000000000|10000000000|1416666667|850000000/);
});

test("AC4: chưa đặt mục tiêu / chưa có ước tính → không insight; không có dòng nào → danh sách rỗng", () => {
  const data = buildYearGoals({
    year: CEO_GOALS_YEAR,
    goals: {
      revenue: row("rev", "HIGHER_BETTER", "VND", 17_000_000_000, null),
      sellingCost: row("sell", "LOWER_BETTER", "PERCENT", 40, null),
      staffCost: null,
      profit: row("profit", "HIGHER_BETTER", "PERCENT", null, 20),
    },
    recordedRevenue: 0,
    canViewMoney: true,
  });
  assert.deepEqual(
    data.cards.map((c) => [c.key, c.badge?.kind ?? null, c.goalId]),
    [
      ["revenue", "missing", "rev"],
      ["sellingCost", "missing", "sell"],
      ["staffCost", null, null],
      ["profit", null, "profit"],
    ],
  );
  assert.equal(data.cards[0].estimate, null, "không hiện 0 thay cho ô trống");
  assert.equal(data.cards[0].progress?.ratio, 0);
  assert.deepEqual(data.insights, []);
});

test("insight tỷ lệ khi chưa có mục tiêu doanh thu: vẫn có dòng, không quy được tiền", () => {
  const input = mockupInput(true);
  const data = buildYearGoals({ ...input, goals: { ...input.goals, revenue: null } });
  assert.deepEqual(
    data.insights.map((i) => [i.key, i.amount, i.moneyHidden]),
    [
      ["sellingCost", null, false],
      ["profit", null, false],
    ],
  );
});

test("G2: điểm / % làm tròn 1 chữ số lẻ, bỏ ',0'", () => {
  assert.equal(formatOneDecimal(70, "vi"), "70");
  assert.equal(formatOneDecimal(4.5, "vi"), "4,5");
  assert.equal(formatOneDecimal(41.7, "en"), "41.7");
  assert.equal(formatOneDecimal(5.0, "en"), "5");
});

test("AC8: SQL OGS-188 chạy lại an toàn trên DB có dữ liệu cũ — chỉ thêm cột (để trống), chèn 3 mục tiêu 2027 khi chưa có; file quay lui xoá cột", () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
  const sql = read("prisma/sql/2026-12-22-ogs188-ceo-goal-ratios.sql");
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT)\b/im);
  assert.doesNotMatch(sql, /^\\/m);
  assert.match(sql, /ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "priorYearEstimate" DECIMAL\(20,2\);/);
  assert.doesNotMatch(sql, /\bUPDATE\b|\bDELETE\b|NOT NULL DEFAULT/i, "không sửa dữ liệu cũ");
  for (const [source, direction, target] of [
    ["SELLING_COST_RATIO", "LOWER_BETTER", 40],
    ["STAFF_COST_RATIO", "LOWER_BETTER", 25],
    ["PROFIT_RATIO", "HIGHER_BETTER", 30],
  ] as const) {
    assert.match(sql, new RegExp(`'${direction}', ${target}::numeric, '${source}'`), source);
  }
  assert.match(sql, /WHERE NOT EXISTS \(/);
  assert.match(sql, /DATE '2027-01-01', DATE '2027-12-31'/);
  const rollback = read("prisma/sql/manual/2026-12-22-ogs188-rollback.sql");
  assert.match(rollback, /DROP COLUMN IF EXISTS "priorYearEstimate"/);
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /priorYearEstimate Decimal\?\s+@db\.Decimal\(20, 2\)/);
  assert.match(schema, /SELLING_COST_RATIO\n(?:\s*\/\/\/[^\n]*\n)?\s*STAFF_COST_RATIO\n\s*PROFIT_RATIO\n\}/);
});
