import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPLETE_TASK_MSG,
  canUndoComplete,
  completeButtonVisible,
  completeDeniedReason,
  completeModeOf,
  completeRefKey,
  completeTargetStatus,
  openChildrenCount,
} from "./complete-task-model";

const agents = new Set(["bot"]);
const base = { viewerId: "u1", isAdmin: false, agentIds: agents };

test("quyền nút: người làm / người phụ trách / Admin được, người khác bị từ chối", () => {
  assert.equal(completeDeniedReason({ ...base, assigneeId: "u1", managerId: null }), null);
  assert.equal(completeDeniedReason({ ...base, assigneeId: "u2", managerId: "u1" }), null);
  assert.equal(completeDeniedReason({ ...base, isAdmin: true, assigneeId: "u2", managerId: "u3" }), null);
  assert.equal(completeDeniedReason({ ...base, assigneeId: "u2", managerId: "u3" }), COMPLETE_TASK_MSG.denied);
  assert.equal(completeDeniedReason({ ...base, assigneeId: null, managerId: null }), COMPLETE_TASK_MSG.denied);
});

test("việc giao cho Agent → không có nút, kể cả Admin / người phụ trách", () => {
  assert.equal(completeDeniedReason({ ...base, assigneeId: "bot", managerId: "u1" }), COMPLETE_TASK_MSG.agentTask);
  assert.equal(completeDeniedReason({ ...base, isAdmin: true, assigneeId: "bot", managerId: null }), COMPLETE_TASK_MSG.agentTask);
});

test("có Người duyệt → Gửi duyệt (Chờ duyệt); không → Hoàn thành (Xong); việc con luôn Hoàn thành", () => {
  assert.equal(completeModeOf("item", [null, undefined]), "complete");
  assert.equal(completeModeOf("item", ["r1", null]), "review");
  assert.equal(completeModeOf("subtask", ["r1"]), "complete");
  assert.equal(completeTargetStatus("complete"), "DONE");
  assert.equal(completeTargetStatus("review"), "IN_REVIEW");
});

test("nút ẩn khi việc đã Xong / Hủy, hoặc đang Chờ duyệt mà có Người duyệt", () => {
  assert.equal(completeButtonVisible("TODO", "complete"), true);
  assert.equal(completeButtonVisible("IN_REVIEW", "complete"), true);
  assert.equal(completeButtonVisible("DONE", "complete"), false);
  assert.equal(completeButtonVisible("CANCELLED", "review"), false);
  assert.equal(completeButtonVisible("IN_REVIEW", "review"), false);
  assert.equal(completeButtonVisible("BLOCKED", "review"), true);
});

test("đếm việc con chưa xong; hoàn tác chỉ khi việc còn ở trạng thái nút đặt", () => {
  assert.equal(openChildrenCount(["DONE", "TODO", "CANCELLED", "IN_PROGRESS"]), 2);
  assert.equal(openChildrenCount([]), 0);
  assert.equal(canUndoComplete("DONE", "DONE", "IN_PROGRESS"), true);
  assert.equal(canUndoComplete("TODO", "DONE", "IN_PROGRESS"), false);
  assert.equal(canUndoComplete("DONE", "DONE", "DONE"), false);
  assert.equal(completeRefKey({ kind: "subtask", id: "x" }), "subtask:x");
});
