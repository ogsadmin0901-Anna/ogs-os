import { test } from "node:test";
import assert from "node:assert/strict";
import { isUnscheduled } from "@/lib/timeline-goal-focus";

test("chip Chưa lên lịch: chỉ việc còn mở — Xong / Hủy không tính (OGS-84)", () => {
  const base = { deadline: null, sprintId: null };
  assert.equal(isUnscheduled({ ...base, status: "TODO" }), true);
  assert.equal(isUnscheduled({ ...base, status: "BLOCKED" }), true);
  assert.equal(isUnscheduled({ ...base, status: "DONE" }), false);
  assert.equal(isUnscheduled({ ...base, status: "CANCELLED" }), false);
  assert.equal(isUnscheduled({ ...base, status: "TODO", sprintId: "s1" }), false);
});
