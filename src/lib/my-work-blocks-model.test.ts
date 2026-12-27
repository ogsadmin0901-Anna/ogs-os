import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTICE_PREVIEW_LIMIT, noticePreview, noticesOpenByDefault, splitOpenDone } from "./my-work-blocks-model";

const rows = [
  { id: "a", status: "DONE" },
  { id: "b", status: "TODO" },
  { id: "c", status: "CANCELLED" },
  { id: "d", status: "IN_PROGRESS" },
  { id: "e", status: "DONE" },
];

test("OGS-315 AC5: ô Tất cả — việc mở trên (giữ thứ tự), việc xong gom riêng", () => {
  const { open, done } = splitOpenDone(rows, "all");
  assert.deepEqual(open.map((r) => r.id), ["b", "d"]);
  assert.deepEqual(done.map((r) => r.id), ["a", "c", "e"]);
});

test("OGS-315: ô khác Tất cả không gom (Hoàn thành hiện thẳng việc xong)", () => {
  for (const status of ["open", "done", "overdue", "cancelled", "archived"] as const) {
    const { open, done } = splitOpenDone(rows, status);
    assert.equal(open.length, rows.length);
    assert.equal(done.length, 0);
  }
});

test("OGS-315: khối không có việc xong → không có dòng Đã xong", () => {
  assert.equal(splitOpenDone([{ status: "TODO" }], "all").done.length, 0);
});

test("OGS-315 AC6: 5 thông báo → hiện 3 + còn 2; mở rộng → đủ 5", () => {
  const list = [1, 2, 3, 4, 5];
  assert.equal(NOTICE_PREVIEW_LIMIT, 3);
  assert.deepEqual(noticePreview(list, false), { shown: [1, 2, 3], hidden: 2 });
  assert.deepEqual(noticePreview(list, true), { shown: list, hidden: 0 });
  assert.deepEqual(noticePreview([1, 2, 3], false), { shown: [1, 2, 3], hidden: 0 });
});

test("OGS-315 AC6: 0 thông báo chưa đọc → khối gập; lỗi tải → mở", () => {
  assert.equal(noticesOpenByDefault([]), false);
  assert.equal(noticesOpenByDefault([1]), true);
  assert.equal(noticesOpenByDefault(null), true);
});
