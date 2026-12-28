import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, OT_PERMISSION_KEYS, PERMISSIONS, SYSTEM_ROLES, V63_PERMISSION_KEYS } from "./catalog";
import {
  ACCOUNT_TYPE_ROLE_KEYS,
  ADMIN_ROLE_LOCKED,
  isRoleColorKey,
  ROLE_COLOR_KEYS,
  roleDeleteBlock,
  roleHasUsersMessage,
  roleInfoChanges,
} from "./role-admin-model";

const role = (over: Partial<Parameters<typeof roleDeleteBlock>[0]>) => ({ key: "custom", isSystem: false, isAdmin: false, userCount: 0, ...over });

test("roleDeleteBlock: role Admin không xoá được", () => {
  assert.equal(roleDeleteBlock(role({ key: "admin", isSystem: true, isAdmin: true })), ADMIN_ROLE_LOCKED);
});

test("roleDeleteBlock: 4 role gắn loại tài khoản (QA, Developer, Business Development, Operation) không xoá được kể cả 0 người", () => {
  for (const key of ["qa", "dev", "sale", "operation"]) {
    assert.match(roleDeleteBlock(role({ key, isSystem: true })) ?? "", /loại tài khoản/, key);
  }
  assert.deepEqual([...ACCOUNT_TYPE_ROLE_KEYS].sort(), ["admin", "dev", "operation", "qa", "sale"]);
});

test("roleDeleteBlock: HR Admin / HR / CEO / Kế toán và role tự tạo xoá được khi 0 người", () => {
  for (const key of ["hr_admin", "hr", "ceo", "accountant"]) {
    assert.equal(roleDeleteBlock(role({ key, isSystem: true })), null, key);
  }
  assert.equal(roleDeleteBlock(role({ key: "release_manager" })), null);
});

test("roleDeleteBlock: role còn người → chặn, báo đúng số người", () => {
  assert.equal(roleDeleteBlock(role({ key: "ceo", isSystem: true, userCount: 3 })), roleHasUsersMessage(3));
  assert.match(roleHasUsersMessage(3), /Role đang có 3 người/);
});

test("roleInfoChanges: chỉ trả trường đã đổi, rỗng ≡ null", () => {
  const before = { name: "Sale", color: null, description: "Kinh doanh / CRM" };
  assert.deepEqual(roleInfoChanges(before, { ...before }), []);
  assert.deepEqual(roleInfoChanges(before, { name: "Business Development", color: "rose", description: "Kinh doanh / CRM" }), [
    { field: "name", oldValue: "Sale", newValue: "Business Development" },
    { field: "color", oldValue: null, newValue: "rose" },
  ]);
  assert.deepEqual(roleInfoChanges(before, { ...before, description: null }), [
    { field: "description", oldValue: "Kinh doanh / CRM", newValue: null },
  ]);
});

test("isRoleColorKey: chỉ nhận key trong bảng màu", () => {
  for (const key of ROLE_COLOR_KEYS) assert.equal(isRoleColorKey(key), true);
  assert.equal(isRoleColorKey("bg-red-500"), false);
  assert.equal(isRoleColorKey(null), false);
  assert.ok(ROLE_COLOR_KEYS.every((key) => key.length <= 20), "vừa cột VARCHAR(20)");
});

test("catalog: role sale hiện tên Business Development, mã nội bộ giữ 'sale'", () => {
  const sale = SYSTEM_ROLES.find((r) => r.key === "sale");
  assert.equal(sale?.name, "Business Development");
});

test("CEO: có đủ mọi quyền Xem; quyền còn thiếu đều là quyền sửa (liệt kê trong PR, không tự cấp)", () => {
  const ceo = new Set<string>(DEFAULT_ROLE_GRANTS.ceo);
  // OGS-166: khoá V6.3 chỉ cấp cho vai trò v63_* (vai trò CEO cũ không đổi — AC7). OGS-195: khoá OT cũng chỉ cho vai v63_*.
  // OGS-206: datahub.ceo.manage chỉ cấp cho vai CEO V6.3 (v63_ceo), không cấp cho vai CEO cũ. OGS-303: ceo.radar cũng vậy.
  // OGS-322: client.delete cũng vậy.
  const v63CeoOnly = new Set<string>(["datahub.ceo.manage", "ceo.radar", "client.delete"]);
  const missing = PERMISSIONS.map((p) => p.key).filter(
    (key) => !ceo.has(key) && !V63_PERMISSION_KEYS.includes(key) && !OT_PERMISSION_KEYS.includes(key) && !v63CeoOnly.has(key),
  );
  assert.deepEqual(
    missing.filter((key) => key.endsWith(".view")),
    [],
  );
  assert.deepEqual(missing, [
    "goals.create",
    "goals.edit_own",
    "goals.edit",
    "goals.delete_own",
    "goals.delete",
    "users.delete",
    "menus.manage",
    "products.create",
    "products.edit",
    "products.delete",
    "notifications.send",
    "chat.manage",
    "spaces.create",
    "finance.manage",
  ]);
});

test("SQL OGS-127: chạy lại an toàn, chỉ đổi tên role sale khi còn tên 'Sale', không đụng quyền", () => {
  const raw = readFileSync(join(process.cwd(), "prisma/sql/2026-12-11-ogs127-role-admin.sql"), "utf8");
  const sql = raw.replace(/^\s*--.*$/gm, "");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "color"/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "role_change_log"/);
  assert.match(sql, /"key" = 'sale'/);
  assert.match(sql, /"name" = 'Sale'/);
  assert.doesNotMatch(sql, /role_permission/);
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT)\b/im);
  assert.doesNotMatch(raw, /^\\/m);
});
