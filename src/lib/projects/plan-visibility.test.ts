import { test } from "node:test";
import assert from "node:assert/strict";
import { isVisibleWork, visibleSubtaskWhere, visibleWorkWhere, VISIBLE_PLAN_STATES } from "./plan-visibility";

test("isVisibleWork: việc người tạo (null) và việc PO đã duyệt hiện như việc thật", () => {
  assert.equal(isVisibleWork(null), true);
  assert.equal(isVisibleWork(undefined), true);
  assert.equal(isVisibleWork("da-duyet"), true);
});

test("isVisibleWork: đề xuất chờ duyệt / cần sửa / đã bỏ KHÔNG là việc thật", () => {
  assert.equal(isVisibleWork("de-xuat"), false);
  assert.equal(isVisibleWork("can-sua"), false);
  assert.equal(isVisibleWork("da-bo"), false);
});

test("isVisibleWork: giá trị lạ coi như việc người tạo (toPlanItemState)", () => {
  assert.equal(isVisibleWork("cho-duyet"), true);
});

test("visibleWorkWhere: OR planState null | da-duyet (không NOT — giữ dòng NULL)", () => {
  assert.deepEqual(visibleWorkWhere(), { OR: [{ planState: null }, { planState: "da-duyet" }] });
  assert.deepEqual(VISIBLE_PLAN_STATES, [null, "da-duyet"]);
});

test("visibleWorkWhere: mỗi lần gọi trả object mới (không dùng chung để bị sửa)", () => {
  assert.notEqual(visibleWorkWhere(), visibleWorkWhere());
});

test("visibleSubtaskWhere: subtask theo việc cha", () => {
  assert.deepEqual(visibleSubtaskWhere(), { workItem: { is: { OR: [{ planState: null }, { planState: "da-duyet" }] } } });
});
