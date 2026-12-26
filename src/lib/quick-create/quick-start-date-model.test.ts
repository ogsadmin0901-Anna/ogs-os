import { test } from "node:test";
import assert from "node:assert/strict";
import { nextMondayAfter, quickStartDate } from "./quick-start-date-model";

test("nextMondayAfter: CN ra ngày mai, T2 ra T2 tuần sau, không bao giờ ra hôm nay", () => {
  assert.equal(nextMondayAfter("2026-12-27"), "2026-12-28"); // CN
  assert.equal(nextMondayAfter("2026-12-28"), "2027-01-04"); // T2
  assert.equal(nextMondayAfter("2026-12-29"), "2027-01-04"); // T3
  assert.equal(nextMondayAfter("2026-12-26"), "2026-12-28"); // T7
  assert.equal(nextMondayAfter("2027-02-26"), "2027-03-01"); // T6 cuối tháng 2
});

test("quickStartDate: theo giờ Việt Nam, không theo giờ UTC", () => {
  // 18:30 UTC ngày 26/12 = 01:30 sáng 27/12 (CN) giờ VN.
  const now = new Date("2026-12-26T18:30:00Z");
  assert.equal(quickStartDate("today", now), "2026-12-27");
  assert.equal(quickStartDate("tomorrow", now), "2026-12-28");
  assert.equal(quickStartDate("nextMonday", now), "2026-12-28");
});

test("quickStartDate: Mai qua năm mới", () => {
  const now = new Date("2026-12-31T05:00:00Z"); // 12:00 31/12 (T5) giờ VN
  assert.equal(quickStartDate("today", now), "2026-12-31");
  assert.equal(quickStartDate("tomorrow", now), "2027-01-01");
  assert.equal(quickStartDate("nextMonday", now), "2027-01-04");
});
