// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/space-role-matrix.test.ts
// Ma trận vai trò × quyền trên trang Cài đặt space → Vai trò & phân quyền: bật / tắt 1 ô, chọn / bỏ cả nhóm của 1 cột,
// theo dõi thay đổi chưa lưu theo vai trò.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyRoleDraft,
  dirtyRoleKeys,
  groupSelection,
  samePermissions,
  setGroupPermissions,
  togglePermission,
} from "./space-role-matrix";

const LOCKED = ["space.view"];

test("samePermissions: so sánh như tập hợp (không phụ thuộc thứ tự, bỏ trùng)", () => {
  assert.equal(samePermissions(["a", "b"], ["b", "a"]), true);
  assert.equal(samePermissions(["a", "a", "b"], ["b", "a"]), true);
  assert.equal(samePermissions(["a"], ["a", "b"]), false);
  assert.equal(samePermissions([], []), true);
});

test("togglePermission: bật / tắt 1 quyền, quyền khoá luôn còn", () => {
  assert.deepEqual(togglePermission(["space.view"], "issue.edit", true, LOCKED).sort(), ["issue.edit", "space.view"]);
  assert.deepEqual(togglePermission(["space.view", "issue.edit"], "issue.edit", false, LOCKED), ["space.view"]);
  // Không tắt được quyền khoá; bật lại quyền đã có không nhân đôi.
  assert.deepEqual(togglePermission(["space.view"], "space.view", false, LOCKED), ["space.view"]);
  assert.deepEqual(togglePermission(["space.view", "issue.edit"], "issue.edit", true, LOCKED).sort(), ["issue.edit", "space.view"]);
  // Không đổi mảng gốc.
  const base = ["space.view"];
  togglePermission(base, "issue.edit", true, LOCKED);
  assert.deepEqual(base, ["space.view"]);
});

test("setGroupPermissions: chọn / bỏ cả nhóm, giữ quyền ngoài nhóm và quyền khoá", () => {
  const group = ["space.view", "space.manage"];
  assert.deepEqual(setGroupPermissions(["issue.edit", "space.view"], group, true, LOCKED).sort(), ["issue.edit", "space.manage", "space.view"]);
  assert.deepEqual(setGroupPermissions(["issue.edit", "space.view", "space.manage"], group, false, LOCKED).sort(), ["issue.edit", "space.view"]);
});

test("groupSelection: all / some / none — bỏ qua quyền khoá", () => {
  const group = ["space.view", "space.manage"];
  assert.equal(groupSelection(["space.view"], group, LOCKED), "none");
  assert.equal(groupSelection(["space.view", "space.manage"], group, LOCKED), "all");
  assert.equal(groupSelection(["space.view", "a"], ["a", "b"], LOCKED), "some");
  // Nhóm chỉ có quyền khoá → coi như đã chọn hết (không có gì để bật).
  assert.equal(groupSelection(["space.view"], ["space.view"], LOCKED), "all");
});

test("applyRoleDraft: lưu bản nháp khác bản đã lưu; trùng bản đã lưu → bỏ nháp", () => {
  const saved = ["space.view", "issue.edit"];
  const d1 = applyRoleDraft({}, "member", ["space.view"], saved);
  assert.deepEqual(d1, { member: ["space.view"] });
  const d2 = applyRoleDraft(d1, "member", ["issue.edit", "space.view"], saved);
  assert.deepEqual(d2, {});
  // Không đổi object gốc.
  assert.deepEqual(d1, { member: ["space.view"] });
});

test("dirtyRoleKeys: vai trò có nháp khác bản đã lưu, theo thứ tự vai trò; bỏ nháp của vai trò đã bị xoá", () => {
  const roles = [
    { key: "manager", permissions: ["space.view", "issue.delete"] },
    { key: "member", permissions: ["space.view"] },
    { key: "viewer", permissions: ["space.view"] },
  ];
  const drafts = { viewer: ["space.view", "issue.edit"], manager: ["space.view"], member: ["space.view"], gone: ["space.view"] };
  assert.deepEqual(dirtyRoleKeys(roles, drafts), ["manager", "viewer"]);
  assert.deepEqual(dirtyRoleKeys(roles, {}), []);
});
