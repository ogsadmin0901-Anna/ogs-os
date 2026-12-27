import { test } from "node:test";
import assert from "node:assert/strict";
import { clampMonthKey, isMonthKey, monthKey, splitMonthKey, withMonth, withYear, yearOptions } from "./year-month-model";

test("isMonthKey: chỉ nhận YYYY-MM tháng 01–12", () => {
  assert.equal(isMonthKey("2026-12"), true);
  assert.equal(isMonthKey("2026-01"), true);
  assert.equal(isMonthKey("2026-13"), false);
  assert.equal(isMonthKey("2026-1"), false);
  assert.equal(isMonthKey("2026-12-01"), false);
  assert.equal(isMonthKey(null), false);
});

test("splitMonthKey / monthKey: tách và ghép lại được", () => {
  assert.deepEqual(splitMonthKey("2026-03"), { year: 2026, month: 3 });
  assert.equal(monthKey(2026, 3), "2026-03");
  assert.equal(monthKey(2026, 12), "2026-12");
});

test("withYear / withMonth: đổi 1 phần, giữ phần kia", () => {
  assert.equal(withYear("2026-12", 2025), "2025-12");
  assert.equal(withMonth("2026-12", 1), "2026-01");
});

test("yearOptions: quanh năm nay, mới nhất trước, luôn có năm đang chọn; không có năm trước 2026 (OGS-286)", () => {
  assert.deepEqual(yearOptions("2026-12", "2026-12-23"), [2027, 2026]);
  assert.deepEqual(yearOptions("2029-12", "2029-12-23"), [2030, 2029, 2028, 2027, 2026]);
  assert.deepEqual(yearOptions("2020-05", "2026-12-23", 1, 0), [2026], "năm đang chọn trước 2026 cũng không hiện");
  assert.deepEqual(yearOptions("2030-01", "2026-12", 0, 0), [2030, 2029, 2028, 2027, 2026]);
});

test("clampMonthKey: tháng trước 01/2026 (link cũ) → 01/2026; còn lại giữ nguyên", () => {
  assert.equal(clampMonthKey("2025-12"), "2026-01");
  assert.equal(clampMonthKey("2026-01"), "2026-01");
  assert.equal(clampMonthKey("2027-05"), "2027-05");
});
