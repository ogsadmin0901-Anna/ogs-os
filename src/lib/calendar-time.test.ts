import { test } from "node:test";
import assert from "node:assert/strict";
import { formatWeekTitle } from "@/lib/calendar-time";

test("formatWeekTitle VI: cùng tháng · khác tháng · khác năm", () => {
  assert.equal(formatWeekTitle("2026-10-13", "vi"), "13 – 19 tháng 10, 2026");
  assert.equal(formatWeekTitle("2026-10-27", "vi"), "27/10 – 2/11/2026");
  assert.equal(formatWeekTitle("2025-12-29", "vi"), "29/12/2025 – 4/1/2026");
  assert.equal(formatWeekTitle("2026-10-13"), "13 – 19 tháng 10, 2026");
});

test("formatWeekTitle EN: cùng tháng · khác tháng · khác năm", () => {
  assert.equal(formatWeekTitle("2026-10-13", "en"), "Oct 13 – 19, 2026");
  assert.equal(formatWeekTitle("2026-10-27", "en"), "Oct 27 – Nov 2, 2026");
  assert.equal(formatWeekTitle("2025-12-29", "en"), "Dec 29, 2025 – Jan 4, 2026");
});
