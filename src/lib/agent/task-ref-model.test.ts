import { test } from "node:test";
import assert from "node:assert/strict";
import { commentScope, isAgentSubtask, NEWEST_COMMENTS_ORDER, oldestFirst, type TaskRef } from "./task-ref-model";

const BOT = "bot-1";

test("isAgentSubtask: subtask giao bot, việc cha giao người → việc riêng của bot", () => {
  assert.equal(isAgentSubtask({ subAssigneeId: BOT, parentAssigneeId: "nguoi-1", botId: BOT }), true);
  assert.equal(isAgentSubtask({ subAssigneeId: BOT, parentAssigneeId: null, botId: BOT }), true);
});

test("isAgentSubtask: việc cha cũng giao chính bot → checklist của US, không phải việc riêng", () => {
  assert.equal(isAgentSubtask({ subAssigneeId: BOT, parentAssigneeId: BOT, botId: BOT }), false);
});

test("isAgentSubtask: subtask chưa giao ai / giao người khác → không phải việc của bot", () => {
  assert.equal(isAgentSubtask({ subAssigneeId: null, parentAssigneeId: "nguoi-1", botId: BOT }), false);
  assert.equal(isAgentSubtask({ subAssigneeId: "nguoi-2", parentAssigneeId: "nguoi-1", botId: BOT }), false);
  assert.equal(isAgentSubtask({ subAssigneeId: "nguoi-2", parentAssigneeId: BOT, botId: BOT }), false);
});

test("commentScope: work_item → workItemId; subtask → subtaskId (không phải id cha)", () => {
  const item: TaskRef = { kind: "workItem", id: "wi-1", spaceId: "sp-1" };
  const sub: TaskRef = { kind: "subtask", id: "st-1", parentId: "wi-1", spaceId: "sp-1" };
  assert.deepEqual(commentScope(item), { workItemId: "wi-1" });
  assert.deepEqual(commentScope(sub), { subtaskId: "st-1" });
});

test("oldestFirst: bình luận đọc MỚI NHẤT trước (desc + take) trả về theo thứ tự cũ → mới, không đổi mảng gốc", () => {
  // 5 bình luận, trần 3: truy vấn desc + take 3 → [c5, c4, c3]; trả cho bot [c3, c4, c5] (không phải 3 bình luận cũ nhất).
  const all = ["c1", "c2", "c3", "c4", "c5"];
  const newest = [...all].reverse().slice(0, 3);
  assert.deepEqual(oldestFirst(newest), ["c3", "c4", "c5"]);
  assert.deepEqual(newest, ["c5", "c4", "c3"]);
  assert.deepEqual(oldestFirst([]), []);
  assert.deepEqual(NEWEST_COMMENTS_ORDER, [{ createdAt: "desc" }, { id: "desc" }]);
});
