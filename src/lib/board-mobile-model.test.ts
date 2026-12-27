import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_MOBILE_QUERY,
  UNASSIGNED_LANE,
  defaultStatusCollapsed,
  groupByPerson,
  groupByStatus,
  isCollapsed,
  moveTargets,
  personGroupKey,
  statusGroupKey,
} from "./board-mobile-model";

const STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"] as const;

const item = (id: string, status: string, assignee: string | null = null) => ({ id, status, assignee: assignee ? { id: assignee } : null });

test("ngưỡng điện thoại là ≤ 768px", () => {
  assert.equal(BOARD_MOBILE_QUERY, "(max-width: 768px)");
});

test("groupByStatus: đủ 6 nhóm theo thứ tự cột, nhóm rỗng vẫn có, trạng thái lạ bỏ qua", () => {
  const groups = groupByStatus([item("a", "DONE"), item("b", "TODO"), item("c", "WEIRD"), item("d", "TODO")], STATUSES);
  assert.deepEqual(groups.map((g) => g.status), [...STATUSES]);
  assert.deepEqual(groups[0].items.map((i) => i.id), ["b", "d"]);
  assert.deepEqual(groups[3].items.map((i) => i.id), ["a"]);
  assert.equal(groups[5].items.length, 0);
  assert.equal(groups.reduce((n, g) => n + g.items.length, 0), 3);
});

test("groupByPerson: người theo thứ tự gặp trước, Chưa giao cuối, việc xếp theo trạng thái", () => {
  const lanes = groupByPerson(
    [item("1", "DONE", "u2"), item("2", "TODO"), item("3", "TODO", "u1"), item("4", "TODO", "u2"), item("5", "IN_PROGRESS"), item("6", "TODO", "u2")],
    STATUSES,
  );
  assert.deepEqual(lanes.map((l) => l.id), ["u2", "u1", UNASSIGNED_LANE]);
  assert.deepEqual(lanes[0].items.map((i) => i.id), ["4", "6", "1"]);
  assert.deepEqual(lanes[2].items.map((i) => i.id), ["2", "5"]);
});

test("groupByPerson: không có việc → không có nhóm; không có việc chưa giao → không có nhóm Chưa giao", () => {
  assert.deepEqual(groupByPerson([], STATUSES), []);
  assert.deepEqual(groupByPerson([item("1", "TODO", "u1")], STATUSES).map((l) => l.id), ["u1"]);
});

test("thu gọn mặc định: Hoàn thành, Hủy và nhóm 0 việc", () => {
  assert.equal(defaultStatusCollapsed("DONE", 5), true);
  assert.equal(defaultStatusCollapsed("CANCELLED", 2), true);
  assert.equal(defaultStatusCollapsed("TODO", 0), true);
  assert.equal(defaultStatusCollapsed("TODO", 3), false);
  assert.equal(defaultStatusCollapsed("BLOCKED", 1), false);
});

test("isCollapsed: lựa chọn của người dùng thắng mặc định", () => {
  const key = statusGroupKey("DONE");
  assert.equal(isCollapsed(key, true, {}), true);
  assert.equal(isCollapsed(key, true, { [key]: false }), false);
  assert.equal(isCollapsed(personGroupKey("u1"), false, { [key]: true }), false);
  assert.notEqual(statusGroupKey("x"), personGroupKey("x"));
});

test("moveTargets: mọi trạng thái trừ trạng thái hiện tại, giữ thứ tự", () => {
  assert.deepEqual(moveTargets("TODO", STATUSES), ["IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"]);
  assert.deepEqual(moveTargets("CANCELLED", STATUSES), ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"]);
});
