import { test } from "node:test";
import assert from "node:assert/strict";
import { myTaskTargetOf, showDeleteButton, type DeleteButtonFacts } from "./my-work-archive-model";

const none: DeleteButtonFacts = {
  isAdmin: false,
  isEpic: false,
  finBlocked: false,
  isCreator: false,
  canDeleteOthers: false,
  serverAny: false,
  serverOwn: false,
  isOwn: false,
};

test("OGS-270 AC4: không phải người tạo, không phải CEO/Admin → không có nút Xoá (kể cả là người làm có quyền Xoá việc của mình)", () => {
  assert.equal(showDeleteButton(none), false);
  assert.equal(showDeleteButton({ ...none, serverOwn: true, isOwn: true }), false, "người làm / phụ trách không thấy nút ở màn này");
});

test("OGS-270: người tạo (máy chủ cho xoá việc của mình) · vai Xoá việc của người khác · Admin → có nút Xoá", () => {
  assert.equal(showDeleteButton({ ...none, isCreator: true, serverOwn: true, isOwn: true }), true);
  assert.equal(showDeleteButton({ ...none, canDeleteOthers: true, serverAny: true }), true);
  assert.equal(showDeleteButton({ ...none, isAdmin: true }), true);
});

test("OGS-270: máy chủ không cho xoá → ẩn nút (không hiện nút chắc chắn lỗi)", () => {
  // Người tạo nhưng vai trò không có "Xoá việc của mình".
  assert.equal(showDeleteButton({ ...none, isCreator: true, isOwn: true }), false);
});

test("OGS-270: Epic và việc Finance CEO chỉ xem → không có nút Xoá, kể cả Admin", () => {
  assert.equal(showDeleteButton({ ...none, isAdmin: true, isEpic: true }), false);
  assert.equal(showDeleteButton({ ...none, canDeleteOthers: true, serverAny: true, finBlocked: true }), false);
});

test("myTaskTargetOf: việc / việc con", () => {
  assert.deepEqual(myTaskTargetOf({ kind: "item", id: "w1" }), { kind: "item", id: "w1" });
  assert.deepEqual(myTaskTargetOf({ kind: "subtask", id: "s1" }), { kind: "subtask", id: "s1" });
});
