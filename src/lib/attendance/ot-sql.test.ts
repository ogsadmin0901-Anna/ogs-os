import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, OT_PERMISSION_KEYS, PERMISSIONS, V63_OT_GRANTS } from "@/lib/rbac/catalog";

// OGS-195: file SQL tạo 3 bảng OT + quyền — chỉ thêm, chạy lại an toàn; quyền khớp catalog; file quay lui DROP đúng 3 bảng.

const root = process.cwd();
const SQL = readFileSync(join(root, "prisma/sql/2026-12-23-ogs195-ot.sql"), "utf8");
const ROLLBACK = readFileSync(join(root, "prisma/sql/manual/2026-12-23-ogs195-ot-rollback.sql"), "utf8");
const SCHEMA = readFileSync(join(root, "prisma/schema.prisma"), "utf8");
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");

test("file SQL: chỉ thêm (không xoá / sửa dữ liệu cũ), chạy lại an toàn, không BEGIN / COMMIT, không lệnh psql", () => {
  const c = code(SQL);
  assert.doesNotMatch(c.replace(/ON (DELETE|UPDATE) (SET NULL|CASCADE|RESTRICT|NO ACTION)/g, ""), /\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i);
  assert.doesNotMatch(c, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(SQL, /^\s*\\/m);
  for (const m of c.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (?!IF NOT EXISTS)/g)) assert.fail(`thiếu IF NOT EXISTS: ${m[0]}`);
  for (const m of c.matchAll(/ADD CONSTRAINT "(\w+)"/g)) assert.match(c, new RegExp(`conname = '${m[1]}'`), m[1]);
  assert.equal((c.match(/INSERT INTO/g) ?? []).length, (c.match(/ON CONFLICT DO NOTHING;/g) ?? []).length);
  for (const table of ["ot_requests", "ot_approvals", "attendance_periods"]) {
    assert.match(c, new RegExp(`CREATE TABLE IF NOT EXISTS "${table}"`), table);
    assert.match(SCHEMA, new RegExp(`@@map\\("${table}"\\)`), table);
  }
  assert.match(c, /"ot_requests_user_id_ot_date_from_time_key" ON "ot_requests"\("user_id", "ot_date", "from_time"\)/);
  assert.match(c, /"attendance_periods_period_emp_id_key" ON "attendance_periods"\("period", "emp_id"\)/);
});

test("AC10: bảng OT không có cột tiền", () => {
  for (const m of code(SQL).matchAll(/CREATE TABLE IF NOT EXISTS "\w+" \(([\s\S]*?)\n\);/g)) {
    assert.doesNotMatch(m[1], /amount|money|salary|pay|rate|vnd/i);
  }
});

test("quyền: file SQL cấp đúng V63_OT_GRANTS, nhãn khớp catalog; vai trò cũ không có khoá OT", () => {
  const c = code(SQL);
  const pairs = [...c.matchAll(/\('(v63_\w+)', '([\w.]+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort();
  const expected = Object.entries(V63_OT_GRANTS)
    .flatMap(([role, keys]) => keys.map((k) => `${role} ${k}`))
    .sort();
  assert.deepEqual(pairs, expected);
  const permRows = [...c.slice(c.indexOf('INSERT INTO "permission"')).matchAll(/\('([\w.]+)', '(\w+)', '([^']*)'\)/g)];
  assert.deepEqual(permRows.map((m) => m[1]).sort(), [...OT_PERMISSION_KEYS].sort());
  for (const [, key, module, label] of permRows) {
    const p = PERMISSIONS.find((x) => x.key === key);
    assert.equal(p?.module, module, key);
    assert.equal(p?.label, label, key);
  }
  for (const [role, grants] of Object.entries(DEFAULT_ROLE_GRANTS)) {
    if (role.startsWith("v63_")) continue;
    for (const k of OT_PERMISSION_KEYS) assert.ok(!(grants as readonly string[]).includes(k), `${role} có ${k}`);
  }
  // Finance V6.3 không có quyền OT nào.
  assert.ok(!DEFAULT_ROLE_GRANTS.v63_fin.some((k) => k.startsWith("ot.")));
});

test("file quay lui nằm ở prisma/sql/manual, DROP đúng 3 bảng OT và gỡ 4 khoá OT", () => {
  const c = code(ROLLBACK);
  for (const table of ["ot_approvals", "ot_requests", "attendance_periods"]) assert.match(c, new RegExp(`DROP TABLE IF EXISTS "${table}"`));
  assert.equal((c.match(/DROP TABLE/g) ?? []).length, 3);
  for (const m of c.matchAll(/"key" IN \(([^)]*)\)/g)) {
    const keys = (m[1].match(/'[^']+'/g) ?? []).map((k) => k.slice(1, -1)).sort();
    assert.deepEqual(keys, [...OT_PERMISSION_KEYS].sort());
  }
});
