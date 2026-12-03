import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBacklogSections, isOpenSprint, openSprints } from "./backlog-sections";

const sprints = [
  { id: "s1", status: "COMPLETED" },
  { id: "s2", status: "ACTIVE" },
  { id: "s3", status: "PLANNING" },
];

const task = (id: string, sprintId: string | null, type = "Task") => ({ id, sprintId, workItemType: { name: type } });

test("sprint đã hoàn thành không hiện ở Backlog", () => {
  assert.equal(isOpenSprint({ status: "COMPLETED" }), false);
  assert.equal(isOpenSprint({ status: "ACTIVE" }), true);
  assert.deepEqual(
    openSprints(sprints).map((s) => s.id),
    ["s2", "s3"],
  );
});

test("mục: sprint chưa hoàn thành theo thứ tự đầu vào, rồi Backlog; việc giữ thứ tự", () => {
  const items = [task("a", null), task("b", "s3"), task("c", "s2"), task("d", null), task("e", "s2"), task("f", "s1")];
  const sections = buildBacklogSections(sprints, items);
  assert.deepEqual(
    sections.map((s) => [s.sprint?.id ?? "backlog", s.items.map((i) => i.id)]),
    [
      ["s2", ["c", "e"]],
      ["s3", ["b"]],
      ["backlog", ["a", "d"]],
    ],
  );
});

test("bỏ Epic; space trống vẫn có mục Backlog rỗng", () => {
  const sections = buildBacklogSections([], [task("x", null, "Epic")]);
  assert.deepEqual(sections, [{ sprint: null, items: [] }]);
});
