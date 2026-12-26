import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPANY_START_DATE,
  COMPANY_START_MONTH,
  COMPANY_START_YEAR,
  clampStartDate,
  clampStartMonth,
  clampStartYear,
  clampStartYearMonth,
  isSelectableYear,
  selectableYears,
  startFloor,
} from "./company-start";

// OGS-286 — OGS thành lập 2026: ô chọn năm / kỳ không đi dưới năm này.

test("hằng số: năm 2026, tháng 01/2026, ngày 01/01/2026", () => {
  assert.equal(COMPANY_START_YEAR, 2026);
  assert.equal(COMPANY_START_MONTH, "2026-01");
  assert.equal(COMPANY_START_DATE, "2026-01-01");
});

test("năm: bỏ / kéo năm trước 2026, giữ thứ tự và kiểu", () => {
  assert.equal(clampStartYear(2024), 2026);
  assert.equal(clampStartYear(2028), 2028);
  assert.equal(isSelectableYear(2025), false);
  assert.equal(isSelectableYear(2026), true);
  assert.equal(isSelectableYear(Number.NaN), false);
  assert.deepEqual(selectableYears([2027, 2026, 2025, 2024]), [2027, 2026]);
  assert.deepEqual(selectableYears(["2025", "2026"]), ["2026"]);
});

test("tháng / ngày / năm + tháng trước mốc → kỳ đầu tiên hợp lệ", () => {
  assert.equal(clampStartMonth("2025-12"), "2026-01");
  assert.equal(clampStartMonth("2026-07"), "2026-07");
  assert.equal(clampStartDate("2025-12-31"), "2026-01-01");
  assert.equal(clampStartDate("2026-03-04"), "2026-03-04");
  assert.deepEqual(clampStartYearMonth(2025, 12), { year: 2026, month: 1 });
  assert.deepEqual(clampStartYearMonth(2026, 12), { year: 2026, month: 12 });
  assert.deepEqual(clampStartYearMonth(Number.NaN, 3), { year: Number.NaN, month: 3 });
});

test("startFloor: mốc nhỏ nhất của bộ chọn không sớm hơn 2026", () => {
  assert.equal(startFloor(undefined, "date"), "2026-01-01");
  assert.equal(startFloor("2000-01-01", "date"), "2026-01-01");
  assert.equal(startFloor("2026-06-01", "date"), "2026-06-01");
  assert.equal(startFloor(undefined, "month"), "2026-01");
  assert.equal(startFloor("2027-03", "month"), "2027-03");
});
