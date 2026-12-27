import { test } from "node:test";
import assert from "node:assert/strict";
import { backlogMoveOrder, moveNextTo, moveScope, visibleNeighbors } from "./backlog-move-model";

test("visibleNeighbors: liền trên / liền dưới theo nhóm đang hiện; đầu / cuối nhóm → null", () => {
  const group = [{ id: "a" }, { id: "c" }, { id: "e" }];
  assert.deepEqual(visibleNeighbors(group, 0), { prevId: null, nextId: "c" });
  assert.deepEqual(visibleNeighbors(group, 1), { prevId: "a", nextId: "e" });
  assert.deepEqual(visibleNeighbors(group, 2), { prevId: "c", nextId: null });
  assert.deepEqual(visibleNeighbors([{ id: "a" }], 0), { prevId: null, nextId: null });
});

test("moveNextTo: Lên → ngay trước việc liền trên, Xuống → ngay sau việc liền dưới", () => {
  assert.deepEqual(moveNextTo(["a", "b", "c"], "b", "a", "up"), ["b", "a", "c"]);
  assert.deepEqual(moveNextTo(["a", "b", "c"], "b", "c", "down"), ["a", "c", "b"]);
});

test("moveNextTo: việc bị lọc ẩn giữ nguyên thứ tự so với nhau, chỉ việc được bấm đổi chỗ", () => {
  // Đang hiện: a, e (b, c, d bị lọc ẩn). Bấm Lên ở e → e ngay trước a; b, c, d giữ thứ tự.
  assert.deepEqual(moveNextTo(["a", "b", "c", "d", "e"], "e", "a", "up"), ["e", "a", "b", "c", "d"]);
  // Bấm Xuống ở a → a ngay sau e.
  assert.deepEqual(moveNextTo(["a", "b", "c", "d", "e"], "a", "e", "down"), ["b", "c", "d", "e", "a"]);
});

test("moveNextTo: thiếu id / trùng id / không đổi → null", () => {
  assert.equal(moveNextTo(["a", "b"], "a", "x", "down"), null);
  assert.equal(moveNextTo(["a", "b"], "a", "a", "up"), null);
  assert.equal(moveNextTo(["a", "b"], "a", "b", "up"), null);
});

test("moveScope: mọi việc theo thứ tự hiện tại; quá giới hạn → chỉ việc cùng sprint với 2 việc đổi chỗ", () => {
  const items = [
    { id: "a", sprintId: "s1" }, { id: "b", sprintId: null }, { id: "c", sprintId: "s2" }, { id: "d", sprintId: "s1" },
  ];
  assert.deepEqual(moveScope(items, "a", "d", 10), ["a", "b", "c", "d"]);
  assert.deepEqual(moveScope(items, "a", "d", 3), ["a", "d"]);
  assert.deepEqual(moveScope(items, "b", "c", 3), ["b", "c"]);
});

test("backlogMoveOrder: việc khác sprint vẫn giữ thứ tự tương đối", () => {
  const items = [
    { id: "a", sprintId: "s1" }, { id: "b", sprintId: null }, { id: "c", sprintId: "s1" }, { id: "d", sprintId: null },
  ];
  assert.deepEqual(backlogMoveOrder(items, "d", "b", "up", 1000), ["a", "d", "b", "c"]);
  assert.equal(backlogMoveOrder(items, "a", "a", "up", 1000), null);
});
