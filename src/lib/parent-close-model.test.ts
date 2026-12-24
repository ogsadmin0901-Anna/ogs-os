// node:test — chạy: node --import tsx --test src/lib/parent-close-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldOfferParentClose, type ParentCloseInput } from "@/lib/parent-close-model";

// OGS-239 — không tự đóng việc cha; tick xong việc con cuối cùng → hỏi "Đóng luôn việc cha?".

const done = { status: "DONE", progress: null };
const todo = { status: "TODO", progress: null };
const base: ParentCloseInput = { childBefore: "TODO", childAfter: "DONE", parentStatus: "IN_PROGRESS", subtasks: [done, done], canEditParent: true };

test("AC3: cha P có C1, C2 — tick xong C1 (C2 còn dở) → không hỏi", () => {
  assert.equal(shouldOfferParentClose({ ...base, subtasks: [done, todo] }), false);
  // Việc con còn dở dù đã 99% → chưa hỏi.
  assert.equal(shouldOfferParentClose({ ...base, subtasks: [done, { status: "IN_PROGRESS", progress: 99 }] }), false);
});

test("AC4: C1 đã xong, tick xong C2 → hỏi Đóng luôn việc cha", () => {
  assert.equal(shouldOfferParentClose(base), true);
  // Việc con còn lại đạt 100% theo % tay cũng tính là xong.
  assert.equal(shouldOfferParentClose({ ...base, subtasks: [done, { status: "IN_PROGRESS", progress: 100 }] }), true);
});

test("việc cha đã Hoàn thành / Đã huỷ → không hỏi", () => {
  assert.equal(shouldOfferParentClose({ ...base, parentStatus: "DONE" }), false);
  assert.equal(shouldOfferParentClose({ ...base, parentStatus: "CANCELLED" }), false);
});

test("mở lại việc con / việc con vốn đã xong / đổi sang trạng thái khác → không hỏi, không đụng việc cha", () => {
  assert.equal(shouldOfferParentClose({ ...base, childBefore: "DONE", childAfter: "TODO", subtasks: [done, todo] }), false);
  assert.equal(shouldOfferParentClose({ ...base, childBefore: "DONE", childAfter: "DONE" }), false);
  assert.equal(shouldOfferParentClose({ ...base, childAfter: "IN_PROGRESS" }), false);
});

test("người tick không có quyền sửa việc cha → không hỏi", () => {
  assert.equal(shouldOfferParentClose({ ...base, canEditParent: false }), false);
});

// AC5 / AC6: mọi lối tick (chi tiết việc, Lịch, Tuần, Việc của tôi, API / agent) chỉ ghi ĐÚNG việc theo id — không còn bước nào tự đóng
// việc cha. Chặn bằng cách soát mã nguồn các lối ghi trạng thái: không gọi lại hàm tự đóng cũ, không markDone việc cha.
const TICK_PATHS = [
  "src/actions/work-items.ts",
  "src/actions/calendar-tasks.ts",
  "src/actions/work-week.ts",
  "src/actions/complete-task.ts",
  "src/lib/agent/tasks.ts",
  "src/lib/work-item-auto-done.ts",
];

test("AC5 + AC6: không lối đổi trạng thái nào tự đóng việc cha (kể cả API / agent)", () => {
  for (const path of TICK_PATHS) {
    const source = readFileSync(path, "utf8");
    assert.equal(/completeParentIfChecklistDone|parentCompletesAfterSubtaskDone/.test(source), false, `${path} còn tự đóng việc cha`);
  }
  const agent = readFileSync("src/lib/agent/tasks.ts", "utf8");
  assert.equal(/markDone\(tx, \{ kind: "workItem", id: ref\.parentId/.test(agent), false, "agent còn markDone việc cha khi subtask Xong");
});
