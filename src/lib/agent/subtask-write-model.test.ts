import { test } from "node:test";
import assert from "node:assert/strict";
import { TaskInputError } from "./task-write-model";
import { parseSubtaskPatch, SUBTASK_PATCH_FIELDS } from "./subtask-write-model";

test("parseSubtaskPatch: assignee / repos / status hợp lệ → giữ đúng các trường gửi lên", () => {
  assert.deepEqual(parseSubtaskPatch({ assignee: "binh.lt" }), { assignee: "binh.lt" });
  assert.deepEqual(parseSubtaskPatch({ assignee: null }), { assignee: null });
  assert.deepEqual(parseSubtaskPatch({ status: "DONE", repos: ["Arena-QMS", "arena-qms"] }), { status: "DONE", repos: ["arena-qms"] });
  assert.deepEqual(parseSubtaskPatch({ repos: [] }), { repos: [] });
});

test("parseSubtaskPatch: trường task khác (type, parent, sprint, labels…) → 400 Subtask không đổi được <trường>", () => {
  for (const field of ["title", "description", "type", "parent", "sprint", "labels", "targets", "points", "deadline", "priority"]) {
    assert.throws(() => parseSubtaskPatch({ [field]: "x" }), (err: unknown) => err instanceof TaskInputError && err.message === `Subtask không đổi được ${field}`);
  }
  assert.throws(
    () => parseSubtaskPatch({ assignee: "binh.lt", type: "Bug", sprint: "current" }),
    (err: unknown) => err instanceof TaskInputError && err.message === "Subtask không đổi được type, sprint",
  );
});

test("parseSubtaskPatch: trường lạ cũng bị từ chối, không lặng lẽ bỏ qua", () => {
  assert.throws(() => parseSubtaskPatch({ foo: 1 }), /Subtask không đổi được foo/);
});

test("parseSubtaskPatch: giá trị sai dạng → lỗi như PATCH task", () => {
  assert.throws(() => parseSubtaskPatch({ status: "DOING" }), TaskInputError);
  assert.throws(() => parseSubtaskPatch({ repos: "arena-qms" }), TaskInputError);
  assert.throws(() => parseSubtaskPatch({ assignee: 12 }), TaskInputError);
});

test("parseSubtaskPatch: body rỗng / không phải object → lỗi", () => {
  assert.throws(() => parseSubtaskPatch({}), /Không có trường nào để sửa/);
  assert.throws(() => parseSubtaskPatch(null), TaskInputError);
  assert.throws(() => parseSubtaskPatch(["status"]), TaskInputError);
});

test("SUBTASK_PATCH_FIELDS: đúng 4 trường (thêm Người phụ trách)", () => {
  assert.deepEqual([...SUBTASK_PATCH_FIELDS], ["assignee", "manager", "repos", "status"]);
});

test("parseSubtaskPatch: manager (username / null) → giữ nguyên; sai dạng → lỗi", () => {
  assert.deepEqual(parseSubtaskPatch({ manager: "lan.nt" }), { manager: "lan.nt" });
  assert.deepEqual(parseSubtaskPatch({ manager: null, status: "TODO" }), { manager: null, status: "TODO" });
  assert.throws(() => parseSubtaskPatch({ manager: 5 }), TaskInputError);
});
