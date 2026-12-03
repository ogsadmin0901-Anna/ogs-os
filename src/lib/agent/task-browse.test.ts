import { test } from "node:test";
import assert from "node:assert/strict";
import { BROWSE_LIMIT_DEFAULT, BROWSE_LIMIT_MAX, BrowseQueryError, parseBrowseQuery } from "./task-browse";

const q = (params: Record<string, string>) => parseBrowseQuery((name) => params[name] ?? null);

test("duyệt task: mặc định mọi trạng thái, 20 việc, không lọc sprint", () => {
  assert.deepEqual(q({}), { spaceKey: undefined, statuses: [], assignee: undefined, q: undefined, currentSprint: false, limit: BROWSE_LIMIT_DEFAULT });
});

test("duyệt task: đọc space / trạng thái / người giao / tìm chữ / sprint", () => {
  const r = q({ space: " exc ", status: "todo, in_progress,TODO", assignee: "huy.nv", q: "  thẻ QR ", sprint: "current", limit: "5" });
  assert.equal(r.spaceKey, "EXC");
  assert.deepEqual(r.statuses, ["TODO", "IN_PROGRESS"]);
  assert.equal(r.assignee, "huy.nv");
  assert.equal(r.q, "thẻ QR");
  assert.equal(r.currentSprint, true);
  assert.equal(r.limit, 5);
});

test("duyệt task: giới hạn tối đa 50, số lạ về mặc định", () => {
  assert.equal(q({ limit: "500" }).limit, BROWSE_LIMIT_MAX);
  assert.equal(q({ limit: "abc" }).limit, BROWSE_LIMIT_DEFAULT);
  assert.equal(q({ limit: "-3" }).limit, BROWSE_LIMIT_DEFAULT);
});

test("duyệt task: trạng thái / sprint sai → lỗi rõ ràng", () => {
  assert.throws(() => q({ status: "DOING" }), BrowseQueryError);
  assert.throws(() => q({ sprint: "next" }), BrowseQueryError);
  assert.throws(() => q({ q: "x".repeat(201) }), BrowseQueryError);
});
