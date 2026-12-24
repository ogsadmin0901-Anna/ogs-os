// node:test — chạy: npx tsx --test src/lib/checklist-auto-done.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { checklistCompletesParent, manualPercentCompletes } from "@/lib/checklist-auto-done";

test("mọi subtask Xong / 100% → đủ điều kiện hỏi đóng việc cha; còn 1 subtask dở (kể cả 99%) → chưa", () => {
  const done = { status: "DONE", progress: null };
  assert.equal(checklistCompletesParent("IN_PROGRESS", [done, done, done, done]), true);
  assert.equal(checklistCompletesParent("TODO", [done, { status: "IN_PROGRESS", progress: 100 }]), true);
  assert.equal(checklistCompletesParent("IN_PROGRESS", [done, { status: "IN_PROGRESS", progress: 99 }]), false);
  assert.equal(checklistCompletesParent("IN_PROGRESS", [done, { status: "TODO", progress: null }]), false);
});

test("việc cha đã Xong / không có checklist → không đổi gì", () => {
  assert.equal(checklistCompletesParent("DONE", [{ status: "DONE", progress: null }]), false);
  assert.equal(checklistCompletesParent("IN_PROGRESS", []), false);
});

test("% tay lên 100 → Xong; dưới 100 hoặc đã Xong → không", () => {
  assert.equal(manualPercentCompletes("IN_PROGRESS", 100), true);
  assert.equal(manualPercentCompletes("TODO", 99), false);
  assert.equal(manualPercentCompletes("DONE", 100), false);
});
