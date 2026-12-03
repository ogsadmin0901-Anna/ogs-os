import { test } from "node:test";
import assert from "node:assert/strict";
import { FEEDBACK_PROJECT_NOT_IN_SPACE, feedbackProjectDenial, feedbacksInProject } from "./feedback-project";

test("chỉ gắn được dự án của cùng space với feedback (AC6)", () => {
  assert.equal(feedbackProjectDenial({ spaceId: "exc" }, "exc"), null);
  assert.equal(feedbackProjectDenial({ spaceId: "other" }, "exc"), FEEDBACK_PROJECT_NOT_IN_SPACE);
  assert.equal(feedbackProjectDenial(null, "exc"), FEEDBACK_PROJECT_NOT_IN_SPACE);
});

test("bảng ở tab dự án chỉ giữ feedback của dự án đó; bảng của space giữ tất cả", () => {
  const items = [
    { id: "a", project: { id: "p1" } },
    { id: "b", project: { id: "p2" } },
    { id: "c", project: null },
    { id: "d", project: { id: "p1" } },
  ];
  assert.deepEqual(feedbacksInProject(items, "p1").map((i) => i.id), ["a", "d"]);
  assert.deepEqual(feedbacksInProject(items, "p3"), []);
  assert.equal(feedbacksInProject(items, null), items);
});
