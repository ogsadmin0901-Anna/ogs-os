// node:test — chạy: npx tsx --test src/lib/work-week/panel-progress.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { panelProgress, panelProgressLabel, parsePercentInput } from "@/lib/work-week/panel-progress";

test("work item có subtask → % = trung bình % subtask (Xong = 100), đếm subtask Xong", () => {
  const view = panelProgress({
    kind: "item",
    status: "IN_PROGRESS",
    progress: 90,
    subtasks: [
      { status: "DONE", progress: null },
      { status: "IN_PROGRESS", progress: 50 },
      { status: "TODO", progress: null },
    ],
  });
  assert.deepEqual(view, { mode: "checklist", percent: 50, done: 1, total: 3 });
  assert.equal(panelProgressLabel(view), "50% · theo checklist 1/3");
});

test("checklist thắng cả khi việc cha đã Xong (vẫn theo checklist, không ép 100)", () => {
  const view = panelProgress({
    kind: "item",
    status: "DONE",
    progress: null,
    subtasks: [
      { status: "DONE", progress: null },
      { status: "TODO", progress: 20 },
    ],
  });
  assert.deepEqual(view, { mode: "checklist", percent: 60, done: 1, total: 2 });
});

test("work item không subtask → % nhập tay; chưa cập nhật → 0", () => {
  assert.deepEqual(panelProgress({ kind: "item", status: "IN_PROGRESS", progress: 40, subtasks: [] }), { mode: "manual", percent: 40 });
  assert.deepEqual(panelProgress({ kind: "item", status: "TODO", progress: null }), { mode: "manual", percent: 0 });
  assert.deepEqual(panelProgress({ kind: "item", status: "TODO", progress: undefined, subtasks: null }), { mode: "manual", percent: 0 });
  assert.equal(panelProgressLabel({ mode: "manual", percent: 40 }), "40%");
});

test("Xong, không checklist → luôn 100 (% tay cũ không kéo lùi)", () => {
  const view = panelProgress({ kind: "item", status: "DONE", progress: 30, subtasks: [] });
  assert.deepEqual(view, { mode: "done", percent: 100 });
  assert.equal(panelProgressLabel(view), "100% · Đã xong");
});

test("subtask: % nhập tay, Xong → 100; bỏ qua `subtasks` nếu lỡ truyền", () => {
  assert.deepEqual(panelProgress({ kind: "subtask", status: "IN_PROGRESS", progress: 70 }), { mode: "manual", percent: 70 });
  assert.deepEqual(panelProgress({ kind: "subtask", status: "DONE", progress: 10 }), { mode: "done", percent: 100 });
  assert.deepEqual(
    panelProgress({ kind: "subtask", status: "TODO", progress: 5, subtasks: [{ status: "DONE", progress: null }] }),
    { mode: "manual", percent: 5 },
  );
});

test("% tay ngoài 0..100 / lẻ → kẹp + làm tròn khi hiển thị", () => {
  assert.deepEqual(panelProgress({ kind: "item", status: "TODO", progress: 140 }), { mode: "manual", percent: 100 });
  assert.deepEqual(panelProgress({ kind: "item", status: "TODO", progress: -3 }), { mode: "manual", percent: 0 });
});

test("parsePercentInput: số / có % / dấu phẩy → kẹp 0..100, làm tròn", () => {
  assert.deepEqual(parsePercentInput("60"), { kind: "value", percent: 60 });
  assert.deepEqual(parsePercentInput(" 60 % "), { kind: "value", percent: 60 });
  assert.deepEqual(parsePercentInput("12,5"), { kind: "value", percent: 13 });
  assert.deepEqual(parsePercentInput("150"), { kind: "value", percent: 100 });
  assert.deepEqual(parsePercentInput("-5"), { kind: "value", percent: 0 });
  assert.deepEqual(parsePercentInput("0"), { kind: "value", percent: 0 });
});

test("parsePercentInput: rỗng ≠ không hợp lệ", () => {
  assert.deepEqual(parsePercentInput(""), { kind: "empty" });
  assert.deepEqual(parsePercentInput("   "), { kind: "empty" });
  assert.deepEqual(parsePercentInput("%"), { kind: "empty" });
  assert.deepEqual(parsePercentInput("abc"), { kind: "invalid" });
  assert.deepEqual(parsePercentInput("Infinity"), { kind: "invalid" });
  assert.deepEqual(parsePercentInput("5o"), { kind: "invalid" });
});
