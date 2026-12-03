import { test } from "node:test";
import assert from "node:assert/strict";
import { logSubtaskChanges, subtaskChanges } from "./subtask-activity";

const before = { assigneeId: "u-1", status: "TODO" };

test("subtaskChanges: không đổi / trường không gửi (undefined) → không ghi", () => {
  assert.deepEqual(subtaskChanges(before, {}), []);
  assert.deepEqual(subtaskChanges(before, { assigneeId: "u-1", status: "TODO" }), []);
});

test("subtaskChanges: đổi người làm + trạng thái → 1 dòng mỗi trường", () => {
  assert.deepEqual(subtaskChanges(before, { assigneeId: "bot-1", status: "IN_PROGRESS" }), [
    { field: "assigneeId", oldValue: "u-1", newValue: "bot-1" },
    { field: "status", oldValue: "TODO", newValue: "IN_PROGRESS" },
  ]);
});

test("subtaskChanges: bỏ giao (null) và giao lần đầu (old null) đều ghi", () => {
  assert.deepEqual(subtaskChanges(before, { assigneeId: null }), [{ field: "assigneeId", oldValue: "u-1", newValue: null }]);
  assert.deepEqual(subtaskChanges({ assigneeId: null, status: "TODO" }, { assigneeId: "bot-1" }), [
    { field: "assigneeId", oldValue: null, newValue: "bot-1" },
  ]);
});

test("logSubtaskChanges: ghi createMany đúng subtaskId / userId; không đổi gì → không gọi DB", async () => {
  const calls: unknown[] = [];
  const client = { subtaskActivity: { createMany: async (args: unknown) => (calls.push(args), { count: 0 }) } };
  await logSubtaskChanges(client, "st-1", "actor", before, { status: "TODO" });
  assert.equal(calls.length, 0);
  await logSubtaskChanges(client, "st-1", "actor", before, { status: "DONE" });
  assert.deepEqual(calls, [{ data: [{ subtaskId: "st-1", userId: "actor", field: "status", oldValue: "TODO", newValue: "DONE" }] }]);
});

test("subtaskChanges: đổi người phụ trách → dòng managerId; before không có managerId = trống", () => {
  assert.deepEqual(subtaskChanges(before, { managerId: "u-lan" }), [{ field: "managerId", oldValue: null, newValue: "u-lan" }]);
  assert.deepEqual(subtaskChanges({ ...before, managerId: "u-lan" }, { managerId: "u-lan" }), []);
  assert.deepEqual(subtaskChanges({ ...before, managerId: "u-lan" }, { managerId: null }), [{ field: "managerId", oldValue: "u-lan", newValue: null }]);
  assert.deepEqual(subtaskChanges(before, { managerId: null }), []);
});
