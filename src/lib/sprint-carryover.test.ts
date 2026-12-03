import { test } from "node:test";
import assert from "node:assert/strict";
import { nextSprintFor, type CarrySprint } from "./sprint-carryover";

const s = (id: string, status: string, start: string | null, created = "2026-10-01"): CarrySprint => ({
  id,
  status,
  startDate: start ? new Date(`${start}T00:00:00Z`) : null,
  createdAt: new Date(`${created}T00:00:00Z`),
});

test("đóng sprint: việc chưa xong sang sprint chưa hoàn thành gần nhất sau nó; không có → null (Backlog)", () => {
  const cur = s("t11-3", "ACTIVE", "2026-11-18");
  const all = [s("t10-4", "COMPLETED", "2026-10-26"), cur, s("t12-1", "PLANNING", "2026-11-30"), s("t11-4", "PLANNING", "2026-11-23"), s("x", "COMPLETED", "2026-11-25")];
  assert.equal(nextSprintFor(cur, all)?.id, "t11-4");
  assert.equal(nextSprintFor(cur, [cur, s("old", "PLANNING", "2026-11-01")]), null);
  assert.equal(nextSprintFor(cur, [cur]), null);
  // Sprint chưa có ngày bắt đầu nhưng tạo sau → vẫn nhận (xếp sau các sprint có ngày).
  assert.equal(nextSprintFor(cur, [cur, s("nodate", "PLANNING", null, "2026-11-20")])?.id, "nodate");
});
