// node:test — chạy: npx tsx --test src/lib/sprint-detail.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSprintItems, summarizeSprintGroups, type SprintDetailItem } from "@/lib/sprint-detail";

const SPRINT = "sp-1";

const item = (id: string, over: Partial<SprintDetailItem> = {}): SprintDetailItem => ({
  id,
  key: null,
  taskNumber: null,
  title: id,
  status: "TODO",
  priority: "MEDIUM",
  points: 0,
  type: null,
  assignee: null,
  currentSprint: { id: SPRINT, name: "T.10-03" },
  atRisk: false,
  riskNote: null,
  doneAt: null,
  subtasks: { done: 0, total: 0 },
  ...over,
});

test("chia nhóm: còn ở sprint + DONE → đã hoàn thành · còn ở sprint chưa DONE → chưa xong · đã sang sprint khác / backlog → đã chuyển đi", () => {
  const groups = groupSprintItems(
    [
      item("done", { status: "DONE" }),
      item("doing", { status: "IN_PROGRESS" }),
      item("next", { currentSprint: { id: "sp-2", name: "T.10-04" } }),
      item("backlog", { currentSprint: null }),
      // Sang sprint sau rồi mới xong ở đó → vẫn là "đã chuyển đi" của sprint này.
      item("doneLater", { status: "DONE", currentSprint: { id: "sp-2", name: "T.10-04" } }),
    ],
    SPRINT,
  );
  assert.deepEqual(groups.done.map((i) => i.id), ["done"]);
  assert.deepEqual(groups.open.map((i) => i.id), ["doing"]);
  assert.deepEqual(groups.moved.map((i) => i.id), ["backlog", "doneLater", "next"]);
});

test("đã hoàn thành: xong gần nhất lên đầu, chưa có ngày xong xếp cuối", () => {
  const { done } = groupSprintItems(
    [
      item("a", { status: "DONE", doneAt: "2026-10-21T03:00:00.000Z" }),
      item("b", { status: "DONE", doneAt: null }),
      item("c", { status: "DONE", doneAt: "2026-10-24T03:00:00.000Z" }),
    ],
    SPRINT,
  );
  assert.deepEqual(done.map((i) => i.id), ["c", "a", "b"]);
});

test("chưa xong / đã chuyển đi: theo số việc (EXECUTION-9 trước EXECUTION-10), không số → theo tên", () => {
  const { open } = groupSprintItems(
    [
      item("x10", { taskNumber: 10, title: "B" }),
      item("none-b", { title: "b" }),
      item("x9", { taskNumber: 9, title: "C" }),
      item("none-a", { title: "a" }),
    ],
    SPRINT,
  );
  assert.deepEqual(open.map((i) => i.id), ["x9", "x10", "none-a", "none-b"]);
});

test("tổng hợp: hoàn thành / phạm vi sprint (không tính việc đã chuyển đi) + points", () => {
  const groups = groupSprintItems(
    [
      item("d1", { status: "DONE", points: 3 }),
      item("d2", { status: "DONE", points: 2 }),
      item("o1", { status: "IN_PROGRESS", points: 5 }),
      item("m1", { currentSprint: null, points: 8 }),
    ],
    SPRINT,
  );
  assert.deepEqual(summarizeSprintGroups(groups), {
    scope: 3,
    done: 2,
    open: 1,
    moved: 1,
    percent: 67,
    points: { done: 5, total: 10 },
  });
});

test("sprint trống → 0%, không chia cho 0", () => {
  assert.deepEqual(summarizeSprintGroups(groupSprintItems([], SPRINT)), {
    scope: 0,
    done: 0,
    open: 0,
    moved: 0,
    percent: 0,
    points: { done: 0, total: 0 },
  });
});
