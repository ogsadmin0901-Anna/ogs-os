import { test } from "node:test";
import assert from "node:assert/strict";
import { checklistSync, isWorkingState, parentCompletesAfterSubtaskDone, stateMismatch, workStatusAfter } from "./subtask-transition-model";
import { AI_STATES } from "./pipeline";

test("2 bot cùng nhận 1 subtask: bot đầu đổi ai:dang-code, bot sau gửi from=null đọc lại sau khoá → lệch → 409", () => {
  // Bot đầu: DB chưa có trạng thái, from null → khớp.
  assert.equal(stateMismatch(null, null), false);
  assert.equal(stateMismatch("", null), false);
  // Bot sau đọc lại (sau SELECT … FOR UPDATE) thấy ai:dang-code → lệch.
  assert.equal(stateMismatch(null, AI_STATES.CODING), true);
  assert.equal(stateMismatch(AI_STATES.NEW, AI_STATES.CODING), true);
  assert.equal(stateMismatch(AI_STATES.CODING, AI_STATES.CODING), false);
  // Không gửi from → không kiểm.
  assert.equal(stateMismatch(undefined, AI_STATES.CODING), false);
});

test("workStatusAfter: bước đang làm → TO DO thành IN PROGRESS; Xong → DONE; ai:moi / Cần người / đã đúng → giữ", () => {
  assert.equal(workStatusAfter(AI_STATES.CODING, "TODO"), "IN_PROGRESS");
  assert.equal(workStatusAfter(AI_STATES.REVIEW, "TODO"), "IN_PROGRESS");
  assert.equal(workStatusAfter(AI_STATES.CODING, "IN_PROGRESS"), null);
  assert.equal(workStatusAfter(AI_STATES.NEW, "TODO"), null);
  assert.equal(workStatusAfter(AI_STATES.NEEDS_HUMAN, "TODO"), null);
  assert.equal(workStatusAfter(AI_STATES.DONE, "IN_PROGRESS"), "DONE");
  assert.equal(workStatusAfter(AI_STATES.DONE, "TODO"), "DONE");
  assert.equal(workStatusAfter(AI_STATES.DONE, "DONE"), null);
  assert.equal(isWorkingState(AI_STATES.CODE_REVIEW), true);
});

test("subtask sang Xong khi các subtask khác của cha đã 100% → cha tự Xong", () => {
  const subs = [
    { id: "a", status: "IN_PROGRESS", progress: 40 },
    { id: "b", status: "DONE", progress: null },
    { id: "c", status: "IN_PROGRESS", progress: 100 },
  ];
  assert.equal(parentCompletesAfterSubtaskDone("IN_PROGRESS", subs, "a"), true);
  assert.equal(parentCompletesAfterSubtaskDone("TODO", [{ id: "a", status: "TODO", progress: null }], "a"), true);
});

test("còn subtask chưa xong / cha đã Xong → cha giữ", () => {
  const subs = [
    { id: "a", status: "IN_PROGRESS", progress: null },
    { id: "b", status: "TODO", progress: null },
  ];
  assert.equal(parentCompletesAfterSubtaskDone("IN_PROGRESS", subs, "a"), false);
  assert.equal(parentCompletesAfterSubtaskDone("IN_PROGRESS", [{ id: "a", status: "IN_PROGRESS", progress: 90 }, { id: "b", status: "IN_PROGRESS", progress: 99 }], "a"), false);
  assert.equal(parentCompletesAfterSubtaskDone("DONE", [{ id: "a", status: "TODO", progress: null }], "a"), false);
});

test("US giao Agent Dev có subtask cũng giao Agent Dev → subtask là checklist của dây chuyền US (đổi theo US)", () => {
  const mine = [
    { id: "a", status: "TODO", aiState: null },
    { id: "b", status: "IN_PROGRESS", aiState: null },
    { id: "c", status: "DONE", aiState: null },
  ];
  assert.deepEqual(checklistSync(mine, AI_STATES.CODING)?.subtasks.map((s) => s.id), ["a"]);
  assert.deepEqual(checklistSync(mine, AI_STATES.DONE)?.subtasks.map((s) => s.id), ["a", "b"]);
  assert.equal(checklistSync(mine, AI_STATES.REVIEW), null);
});

test("subtask đang chạy dây chuyền riêng (aiState có giá trị) không bị US kéo theo", () => {
  const mine = [{ id: "own", status: "TODO", aiState: AI_STATES.CODING }];
  assert.equal(checklistSync(mine, AI_STATES.CODING), null);
  assert.equal(checklistSync(mine, AI_STATES.DONE), null);
});
