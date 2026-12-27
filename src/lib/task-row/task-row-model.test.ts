import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_TASK_ROW_OVERRIDES,
  taskRowKey,
  taskRowShown,
  withTaskRowOverrides,
  type TaskRowItem,
  type TaskRowOverrides,
} from "./task-row-model";

// OGS-306 — luật thuần của dòng việc dùng chung.

const row = (patch: Partial<TaskRowItem> = {}): TaskRowItem => ({
  kind: "item",
  id: "w1",
  workItemId: "w1",
  spaceId: "s1",
  key: "TASK-1",
  title: "Việc 1",
  status: "TODO",
  priority: "MEDIUM",
  deadline: null,
  deadlineTime: null,
  deadlineFromParent: false,
  subtitle: null,
  typeName: "Task",
  archived: false,
  canDelete: false,
  ...patch,
});

test("taskRowKey: việc và việc con cùng id vẫn khác khoá", () => {
  assert.equal(taskRowKey(row()), "item:w1");
  assert.equal(taskRowKey(row({ kind: "subtask" })), "subtask:w1");
});

test("withTaskRowOverrides: đổi trạng thái / lưu trữ tại chỗ, không đổi gì thì giữ đối tượng cũ", () => {
  const r = row();
  assert.equal(withTaskRowOverrides(r, NO_TASK_ROW_OVERRIDES), r);
  const o: TaskRowOverrides = { status: new Map([["item:w1", "DONE"]]), archived: new Map([["item:w1", true]]), removed: new Set() };
  const next = withTaskRowOverrides(r, o);
  assert.equal(next.status, "DONE");
  assert.equal(next.archived, true);
  assert.equal(r.status, "TODO", "không sửa dòng gốc");
  const same: TaskRowOverrides = { status: new Map([["item:w1", "TODO"]]), archived: new Map([["item:w1", false]]), removed: new Set() };
  assert.equal(withTaskRowOverrides(r, same), r);
});

test("taskRowShown: mặc định ẩn việc đã lưu trữ, bật công tắc thì hiện; việc vừa xoá luôn ẩn", () => {
  const archived = row({ archived: true });
  assert.equal(taskRowShown(archived, NO_TASK_ROW_OVERRIDES, false), false);
  assert.equal(taskRowShown(archived, NO_TASK_ROW_OVERRIDES, true), true);
  assert.equal(taskRowShown(row(), NO_TASK_ROW_OVERRIDES, false), true);
  // Vừa bấm Lưu trữ (chưa tải lại) → ẩn ngay; vừa Bỏ lưu trữ → hiện ngay.
  const justArchived: TaskRowOverrides = { ...NO_TASK_ROW_OVERRIDES, archived: new Map([["item:w1", true]]) };
  assert.equal(taskRowShown(row(), justArchived, false), false);
  const justRestored: TaskRowOverrides = { ...NO_TASK_ROW_OVERRIDES, archived: new Map([["item:w1", false]]) };
  assert.equal(taskRowShown(archived, justRestored, false), true);
  const removed: TaskRowOverrides = { ...NO_TASK_ROW_OVERRIDES, removed: new Set(["item:w1"]) };
  assert.equal(taskRowShown(row(), removed, true), false);
});
