// node:test — chạy: npx tsx --test src/lib/users/reassign-model.test.ts
// OGS-168: hàng chờ phân công lại khi khóa tài khoản.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canReceive,
  isOpenTaskStatus,
  isStaleQueueTask,
  mergeReceivers,
  newQueueRows,
  queueRow,
  taskRefOf,
  type ReassignTaskRef,
} from "./reassign-model";

const W = (id: string): ReassignTaskRef => ({ kind: "WORK_ITEM", id });
const S = (id: string): ReassignTaskRef => ({ kind: "SUBTASK", id });

test("việc đang mở = chưa Xong / chưa Huỷ", () => {
  for (const s of ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"]) assert.equal(isOpenTaskStatus(s), true, s);
  for (const s of ["DONE", "CANCELLED"]) assert.equal(isOpenTaskStatus(s), false, s);
});

test("AC3: 2 việc + 1 việc con đang mở → 3 mục hàng chờ (đúng cột việc / việc con)", () => {
  const rows = newQueueRows("u1", [W("w1"), W("w2"), S("s1")], []);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows, [
    { userId: "u1", workItemId: "w1", subtaskId: null },
    { userId: "u1", workItemId: "w2", subtaskId: null },
    { userId: "u1", workItemId: null, subtaskId: "s1" },
  ]);
});

test("khóa người không có việc mở → không tạo mục nào", () => {
  assert.deepEqual(newQueueRows("u1", [], []), []);
});

test("khóa lại người đã có mục Chờ → không tạo trùng; việc mới phát sinh thì thêm", () => {
  const pending = [queueRow("u1", W("w1")), queueRow("u1", S("s1"))];
  assert.deepEqual(newQueueRows("u1", [W("w1"), S("s1")], pending), []);
  assert.deepEqual(newQueueRows("u1", [W("w1"), W("w3"), S("s1")], pending), [{ userId: "u1", workItemId: "w3", subtaskId: null }]);
});

test("cùng id nhưng khác loại (việc / việc con) là 2 mục; trùng trong danh sách chỉ 1 mục", () => {
  assert.equal(newQueueRows("u1", [W("x"), S("x")], []).length, 2);
  assert.equal(newQueueRows("u1", [W("x"), W("x")], []).length, 1);
});

test("taskRefOf: đúng 1 cột có giá trị mới là việc hợp lệ", () => {
  assert.deepEqual(taskRefOf({ workItemId: "w", subtaskId: null }), W("w"));
  assert.deepEqual(taskRefOf({ workItemId: null, subtaskId: "s" }), S("s"));
  assert.equal(taskRefOf({ workItemId: null, subtaskId: null }), null);
  assert.equal(taskRefOf({ workItemId: "w", subtaskId: "s" }), null);
});

test("người nhận: chỉ tài khoản Đang hoạt động, người thật, vào được space của việc", () => {
  const ok = { accountStatus: "ACTIVE", role: "DEV", inSpace: true };
  assert.equal(canReceive(ok), true);
  assert.equal(canReceive({ ...ok, accountStatus: "PENDING" }), false);
  assert.equal(canReceive({ ...ok, accountStatus: "LOCKED" }), false);
  assert.equal(canReceive({ ...ok, role: "SYSTEM" }), false);
  assert.equal(canReceive({ ...ok, inSpace: false }), false);
});

test("mục Chờ lỗi thời: việc đã đổi người làm bằng tay hoặc đã Xong / Huỷ → không giao đè", () => {
  assert.equal(isStaleQueueTask({ oldUserId: "u1", assigneeId: "u1", status: "IN_PROGRESS" }), false);
  assert.equal(isStaleQueueTask({ oldUserId: "u1", assigneeId: "u2", status: "IN_PROGRESS" }), true);
  assert.equal(isStaleQueueTask({ oldUserId: "u1", assigneeId: null, status: "TODO" }), true);
  assert.equal(isStaleQueueTask({ oldUserId: "u1", assigneeId: "u1", status: "DONE" }), true);
  assert.equal(isStaleQueueTask({ oldUserId: "u1", assigneeId: "u1", status: "CANCELLED" }), true);
});

test("người nhận = thành viên space + Admin hệ thống (giống luật máy chủ), bỏ trùng, theo tên", () => {
  const members = [{ id: "m2", name: "Bình" }, { id: "a1", name: "An" }];
  const admins = [{ id: "a1", name: "An" }, { id: "a2", name: "Chi" }];
  assert.deepEqual(mergeReceivers(members, admins).map((p) => p.id), ["a1", "m2", "a2"]);
  assert.deepEqual(mergeReceivers([], admins).map((p) => p.id), ["a1", "a2"]);
});
