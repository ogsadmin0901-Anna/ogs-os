import { test } from "node:test";
import assert from "node:assert/strict";
import { userRowActions, type UserRowActionsInput } from "./user-row-actions-model";

const ceo: Omit<UserRowActionsInput, "role" | "isSelf" | "locked"> = {
  canEdit: true,
  canDelete: true,
  canGrantSalary: true,
  viewerIsAdmin: true,
};

test("đủ quyền, tài khoản thường: Sửa + đủ 4 mục, Xoá cuối", () => {
  const r = userRowActions({ ...ceo, role: "DEV", isSelf: false, locked: false });
  assert.equal(r.edit, true);
  assert.deepEqual(r.menu, ["salary", "resetPassword", "lock", "delete"]);
});

test("tài khoản đang khoá → Mở khoá thay cho Khoá", () => {
  const r = userRowActions({ ...ceo, role: "DEV", isSelf: false, locked: true });
  assert.deepEqual(r.menu, ["salary", "resetPassword", "unlock", "delete"]);
});

test("bot SYSTEM: không có xem lương, không đặt lại mật khẩu", () => {
  const r = userRowActions({ ...ceo, role: "SYSTEM", isSelf: false, locked: false });
  assert.equal(r.edit, true);
  assert.deepEqual(r.menu, ["lock", "delete"]);
});

test("chính mình: không khoá, không xoá", () => {
  const r = userRowActions({ ...ceo, role: "ADMIN", isSelf: true, locked: false });
  assert.deepEqual(r.menu, ["salary", "resetPassword"]);
});

test("người xem không phải Admin: dòng Admin chỉ còn xem lương (nếu có quyền cấp lương)", () => {
  const r = userRowActions({ ...ceo, viewerIsAdmin: false, role: "ADMIN", isSelf: false, locked: false });
  assert.equal(r.edit, false);
  assert.deepEqual(r.menu, ["salary"]);
});

test("không có quyền nào → không Sửa, menu rỗng (ẩn nút ⋯)", () => {
  const r = userRowActions({
    canEdit: false,
    canDelete: false,
    canGrantSalary: false,
    viewerIsAdmin: false,
    role: "DEV",
    isSelf: false,
    locked: false,
  });
  assert.equal(r.edit, false);
  assert.deepEqual(r.menu, []);
});

test("chỉ có quyền xoá: menu chỉ có Xoá", () => {
  const r = userRowActions({
    canEdit: false,
    canDelete: true,
    canGrantSalary: false,
    viewerIsAdmin: false,
    role: "QA",
    isSelf: false,
    locked: false,
  });
  assert.equal(r.edit, false);
  assert.deepEqual(r.menu, ["delete"]);
});
