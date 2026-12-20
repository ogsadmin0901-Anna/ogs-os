import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, SYSTEM_ROLES, V63_ACCOUNT_GRANTS, V63_PERMISSION_KEYS, V63_ROLE_GRANTS, type PermissionKey } from "./catalog";
import { hasPermission, mergePermissionKeys, type UserGrants } from "./permission-model";
import { V63_ROLES, v63RoleKey } from "./v63-model";

// OGS-166: bảng quyền V6.3 (spec mục 8) — catalog ↔ file SQL, vai trò cũ không đổi, quyền thực tế gộp quyền riêng.

const root = process.cwd();
const SQL = readFileSync(join(root, "prisma/sql/2026-12-19-ogs166-v63-roles.sql"), "utf8");
const ROLLBACK = readFileSync(join(root, "prisma/sql/manual/2026-12-19-ogs166-v63-roles-rollback.sql"), "utf8");
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");
const user = (roleKey: string, extra: string[] = []): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: mergePermissionKeys(DEFAULT_ROLE_GRANTS[roleKey] ?? [], extra),
});
const can = (roleKey: string, perm: PermissionKey) => hasPermission(user(roleKey), perm);

test("5 role v63_* có trong SYSTEM_ROLES + DEFAULT_ROLE_GRANTS; mọi khoá cấp đều có trong catalog", () => {
  const catalog = new Set<string>(PERMISSIONS.map((p) => p.key));
  for (const role of V63_ROLES) {
    const key = v63RoleKey(role);
    assert.ok(SYSTEM_ROLES.some((r) => r.key === key && !r.isAdmin), key);
    // OGS-168: v63_ceo / v63_ppl thêm quyền quản lý tài khoản (V63_ACCOUNT_GRANTS — file SQL riêng của OGS-168).
    const account = (V63_ACCOUNT_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    assert.deepEqual(DEFAULT_ROLE_GRANTS[key], [...V63_ROLE_GRANTS[key], ...account]);
    for (const k of V63_ROLE_GRANTS[key]) assert.ok(catalog.has(k), `${key}: ${k}`);
  }
  for (const k of V63_PERMISSION_KEYS) assert.ok(catalog.has(k), k);
});

test("bảng quyền mục 8: ô ✔ / trống của từng vai trò", () => {
  const row = (perm: PermissionKey) => V63_ROLES.map((r) => can(v63RoleKey(r), perm));
  //                                               ceo    mgr    staff  fin    ppl
  assert.deepEqual(row("ceo.overview"), [true, false, false, false, false]);
  assert.deepEqual(row("datahub.view"), [true, false, false, false, false]);
  assert.deepEqual(row("modulemap.view"), [true, false, false, false, false]);
  assert.deepEqual(row("finance.view"), [true, false, false, true, false]);
  assert.deepEqual(row("people.view"), [true, false, false, false, true]);
  assert.deepEqual(row("clients.view"), [true, true, true, true, false]);
  assert.deepEqual(row("clients.view_all"), [true, false, false, true, false]);
  assert.deepEqual(row("clients.edit"), [true, true, true, false, false]); // Finance: toàn bộ, chỉ đọc (không sửa CUS)
  assert.deepEqual(row("commercial_ops.view"), [true, false, false, true, false]);
  assert.deepEqual(row("money.collected.view"), [true, false, false, true, false]);
  assert.deepEqual(row("contract.value.view"), [true, true, true, true, false]);
  assert.deepEqual(row("client.create"), [true, true, false, false, false]);
  assert.deepEqual(row("brand.create"), [true, true, false, false, false]);
  assert.deepEqual(row("prj.issue"), [true, false, false, true, false]);
  assert.deepEqual(row("task.approve_submit"), [false, true, false, false, false]);
  assert.deepEqual(row("task.approve_final"), [true, false, false, false, false]);
  assert.deepEqual(row("companyHub.view"), [true, true, true, true, true]);
});

test("AC7: khoá V6.3 không cấp cho vai trò cũ nào (người chưa có v63_role giữ quyền như trước)", () => {
  for (const [roleKey, grants] of Object.entries(DEFAULT_ROLE_GRANTS)) {
    if (roleKey.startsWith("v63_")) continue;
    for (const k of V63_PERMISSION_KEYS) assert.ok(!(grants as readonly string[]).includes(k), `${roleKey} có ${k}`);
  }
});

test("quyền thực tế = role cũ + role v63 + quyền riêng còn hiệu lực", () => {
  const staffPlusFinance = user("v63_staff", ["finance.view"]);
  assert.equal(hasPermission(staffPlusFinance, "finance.view"), true);
  assert.equal(hasPermission(user("v63_staff"), "finance.view"), false);
  const both = mergePermissionKeys([...(DEFAULT_ROLE_GRANTS.dev ?? []), ...V63_ROLE_GRANTS.v63_ppl], ["clients.view"]);
  assert.ok(both.has("quality.view") && both.has("people.view") && both.has("clients.view"));
});

test("file SQL OGS-166: chỉ thêm (không xoá / sửa dữ liệu cũ), chạy lại an toàn, không BEGIN / COMMIT", () => {
  const c = code(SQL);
  // Bỏ luật khoá ngoại (ON DELETE / ON UPDATE …) trước khi tìm lệnh xoá / sửa.
  assert.doesNotMatch(c.replace(/ON (DELETE|UPDATE) (SET NULL|CASCADE|RESTRICT|NO ACTION)/g, ""), /\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i);
  assert.doesNotMatch(c, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(c, /^\s*\\/m);
  const inserts = c.match(/INSERT INTO/g) ?? [];
  const conflicts = c.match(/ON CONFLICT( \("key"\))? DO NOTHING;/g) ?? [];
  assert.equal(conflicts.length, inserts.length);
  for (const m of c.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (?!IF NOT EXISTS)/g)) assert.fail(`thiếu IF NOT EXISTS: ${m[0]}`);
  for (const m of c.matchAll(/ADD COLUMN (?!IF NOT EXISTS)/g)) assert.fail(`thiếu IF NOT EXISTS: ${m[0]}`);
  assert.match(c, /"user_permissions_active_uq" ON "user_permissions" \("user_id", "permission"\) WHERE "revoked_at" IS NULL/);
});

test("file SQL OGS-166 cấp đúng bảng quyền V63_ROLE_GRANTS cho 5 role, đủ dòng permission cho khoá mới", () => {
  const c = code(SQL);
  const pairs = [...c.matchAll(/\('(v63_\w+)', '([\w.]+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort();
  const expected = Object.entries(V63_ROLE_GRANTS)
    .flatMap(([role, keys]) => keys.map((k) => `${role} ${k}`))
    .sort();
  assert.deepEqual(pairs, expected);
  const roles = [...c.matchAll(/\('(v63_\w+)', '[^']+', '[^']+', \d+\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(roles, V63_ROLES.map(v63RoleKey).sort());
  const permRows = [...c.matchAll(/\('([\w.]+)', '(\w+)', '([^']*)'\)/g)];
  assert.deepEqual(permRows.map((m) => m[1]).sort(), [...V63_PERMISSION_KEYS].sort());
  for (const [, key, module, label] of permRows) {
    const p = PERMISSIONS.find((x) => x.key === key);
    assert.equal(p?.module, module, key);
    assert.equal(p?.label, label, key);
  }
});

test("file quay lui nằm ở prisma/sql/manual (phát hành không tự chạy) và chỉ bỏ phần OGS-166", () => {
  const c = code(ROLLBACK);
  assert.match(c, /DROP TABLE IF EXISTS "user_permissions"/);
  assert.match(c, /DROP TABLE IF EXISTS "audit_log"/);
  assert.match(c, /DROP TABLE IF EXISTS "teams"/);
  assert.match(c, /DROP COLUMN IF EXISTS "v63_role"/);
  // Không đụng bảng / role cũ.
  assert.doesNotMatch(c, /DROP COLUMN IF EXISTS "role"\b/);
  for (const m of c.matchAll(/"key" IN \(([^)]*)\)/g)) {
    for (const k of m[1].match(/'[^']+'/g) ?? []) {
      const key = k.slice(1, -1);
      assert.ok(key.startsWith("v63_") || V63_PERMISSION_KEYS.includes(key as PermissionKey), key);
    }
  }
});
