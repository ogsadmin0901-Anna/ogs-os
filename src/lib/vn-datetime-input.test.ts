import { test } from "node:test";
import assert from "node:assert/strict";
import { formatVnDateTime, fromVnLocalInput, toVnLocalInput } from "./vn-datetime-input";

test("Ô giờ nhắc đọc / ghi theo GMT+7", () => {
  assert.equal(toVnLocalInput("2026-12-09T02:30:00.000Z"), "2026-12-09T09:30");
  assert.equal(fromVnLocalInput("2026-12-09T09:30"), "2026-12-09T09:30:00+07:00");
  assert.equal(new Date(fromVnLocalInput("2026-12-09T09:30")!).toISOString(), "2026-12-09T02:30:00.000Z");
  assert.equal(fromVnLocalInput(""), null);
  assert.equal(toVnLocalInput(null), "");
  assert.equal(formatVnDateTime("2026-12-09T02:30:00.000Z"), "09/12/2026 09:30");
});
