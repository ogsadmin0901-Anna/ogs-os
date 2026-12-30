import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_ROLE_GRANTS,
  PERMISSIONS,
  SYSTEM_ROLES,
  V63_ACCOUNT_GRANTS,
  V63_DATAHUB_CEO_GRANTS,
  FINANCE_BANK_SHEET_GRANTS,
  FINANCE_RECON_GRANTS,
  HUB_DELETE_GRANTS,
  V63_OT_GRANTS,
  V63_PERMISSION_KEYS,
  V63_ROLE_GRANTS,
  V63_MGR_EXTRA_GRANTS,
  V63_CEO_RADAR_GRANTS,
  V63_CLIENT_DELETE_GRANTS,
  type PermissionKey,
} from "./catalog";
import { hasPermission, mergePermissionKeys, type UserGrants } from "./permission-model";
import { V63_BASE_ROLES, V63_ROLES, v63RoleKey } from "./v63-model";
import { V63_MATRIX_COLUMNS } from "./v63-role-matrix-model";

// OGS-166: bảng quyền V6.3 (spec mục 8) — catalog ↔ file SQL, vai trò cũ không đổi, quyền thực tế gộp quyền riêng.

const root = process.cwd();
const SQL = readFileSync(join(root, "prisma/sql/2026-12-19-ogs166-v63-roles.sql"), "utf8");
const ROLLBACK = readFileSync(join(root, "prisma/sql/manual/2026-12-19-ogs166-v63-roles-rollback.sql"), "utf8");
const SQL_186 = readFileSync(join(root, "prisma/sql/2026-12-20-ogs186-v63-perm-table.sql"), "utf8");
const ROLLBACK_186 = readFileSync(join(root, "prisma/sql/manual/2026-12-20-ogs186-v63-perm-table-rollback.sql"), "utf8");
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");
const user = (roleKey: string, extra: string[] = []): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: mergePermissionKeys(DEFAULT_ROLE_GRANTS[roleKey] ?? [], extra),
});
const can = (roleKey: string, perm: PermissionKey) => hasPermission(user(roleKey), perm);

test("5 role v63_* có trong SYSTEM_ROLES + DEFAULT_ROLE_GRANTS; mọi khoá cấp đều có trong catalog", () => {
  const catalog = new Set<string>(PERMISSIONS.map((p) => p.key));
  for (const role of V63_BASE_ROLES) {
    const key = v63RoleKey(role);
    assert.ok(SYSTEM_ROLES.some((r) => r.key === key && !r.isAdmin), key);
    // OGS-168: v63_ceo / v63_ppl thêm quyền quản lý tài khoản (V63_ACCOUNT_GRANTS — file SQL riêng của OGS-168).
    const account = (V63_ACCOUNT_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-195: + quyền Chấm công & OT (file SQL riêng của OGS-195).
    const ot = (V63_OT_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-206: + datahub.ceo.manage cho CEO V6.3 (file SQL riêng của OGS-206).
    const ceoHub = (V63_DATAHUB_CEO_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-202: + finance.recon.view cho CEO / Finance V6.3 (file SQL riêng của OGS-202).
    const recon = (FINANCE_RECON_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-395: + finance.bank.sheet cho CEO / Finance V6.3 (file SQL riêng của OGS-395).
    const bankSheet = (FINANCE_BANK_SHEET_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-252: + companyHub.delete cho CEO / People V6.3 (file SQL riêng của OGS-252).
    const hubDelete = (HUB_DELETE_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-272: + Vận hành thương mại cho Quản lý kinh doanh (file SQL riêng của OGS-272).
    const mgrExtra = key === "v63_mgr" ? V63_MGR_EXTRA_GRANTS : [];
    // OGS-303: + ceo.radar cho CEO V6.3 (file SQL riêng của OGS-303).
    const radar = (V63_CEO_RADAR_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    // OGS-322: + client.delete cho CEO V6.3 (file SQL riêng của OGS-322).
    const clientDelete = (V63_CLIENT_DELETE_GRANTS as Record<string, PermissionKey[]>)[key] ?? [];
    assert.deepEqual(DEFAULT_ROLE_GRANTS[key], [
      ...V63_ROLE_GRANTS[key],
      ...account,
      ...ot,
      ...ceoHub,
      ...recon,
      ...bankSheet,
      ...hubDelete,
      ...radar,
      ...clientDelete,
      ...mgrExtra,
    ]);
    for (const k of V63_ROLE_GRANTS[key]) assert.ok(catalog.has(k), `${key}: ${k}`);
  }
  for (const k of V63_PERMISSION_KEYS) assert.ok(catalog.has(k), k);
});

test("bảng quyền mục 8: ô ✔ / trống của từng vai trò", () => {
  const row = (perm: PermissionKey) => V63_BASE_ROLES.map((r) => can(v63RoleKey(r), perm));
  //                                               ceo    mgr    staff  fin    ppl
  assert.deepEqual(row("ceo.overview"), [true, false, false, false, false]);
  assert.deepEqual(row("datahub.view"), [true, false, false, false, false]);
  assert.deepEqual(row("modulemap.view"), [true, false, false, false, false]);
  assert.deepEqual(row("finance.view"), [true, false, false, true, false]);
  assert.deepEqual(row("people.view"), [true, false, false, false, true]);
  assert.deepEqual(row("clients.view"), [true, true, true, true, false]);
  assert.deepEqual(row("clients.view_all"), [true, false, false, true, false]);
  assert.deepEqual(row("clients.edit"), [true, true, true, false, false]); // Finance: toàn bộ, chỉ đọc (không sửa CUS)
  // OGS-186: bỏ Commercial Operations — khoá còn trong danh mục nhưng không vai V6.3 nào có; Manager / Staff không có finance.*.
  assert.deepEqual(row("commercial_ops.view"), [false, false, false, false, false]);
  assert.deepEqual(row("finance.manage"), [false, false, false, true, false]);
  assert.deepEqual(row("work_items.view_all"), [true, false, false, false, false]);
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

test("file SQL OGS-166 (+ OGS-186) cấp đúng bảng quyền V63_ROLE_GRANTS cho 5 role, đủ dòng permission cho khoá mới", () => {
  const c = code(SQL);
  const pairs = new Set([...c.matchAll(/\('(v63_\w+)', '([\w.]+)'\)/g)].map((m) => `${m[1]} ${m[2]}`));
  // OGS-186 chạy sau: gỡ các cặp bị xoá, thêm các cặp cấp bù.
  const s186 = sql186();
  for (const pair of s186.removed) pairs.delete(pair);
  for (const pair of s186.added) pairs.add(pair);
  // Vai gộp (OGS-226) không nằm trong file OGS-166 / 186 (file SQL riêng ở prisma/sql/manual).
  const expected = Object.entries(V63_ROLE_GRANTS)
    .filter(([role]) => role !== "v63_finppl")
    .flatMap(([role, keys]) => keys.map((k) => `${role} ${k}`))
    .sort();
  assert.deepEqual([...pairs].sort(), expected);
  const roles = [...c.matchAll(/\('(v63_\w+)', '[^']+', '[^']+', \d+\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(roles, V63_BASE_ROLES.map(v63RoleKey).sort());
  const permRows = [...c.matchAll(/\('([\w.]+)', '(\w+)', '([^']*)'\)/g)];
  assert.deepEqual(permRows.map((m) => m[1]).sort(), [...V63_PERMISSION_KEYS].sort());
  // OGS-186 chuyển 2 khoá sang nhóm Clients — cột module trong DB do app cập nhật khi khởi động (sync.ts), file đã chạy không sửa.
  const moved186: Record<string, string> = { "contract.value.view": "clients", "prj.issue": "clients" };
  for (const [, key, module, label] of permRows) {
    const p = PERMISSIONS.find((x) => x.key === key);
    assert.equal(p?.module, moved186[key] ?? module, key);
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

// ---------- OGS-186: bảng quyền 8 cột (Anna 20/12) ----------

/** Bảng Anna chốt 20/12: vai → các cột có quyền. */
const TABLE_186: Record<string, readonly string[]> = {
  v63_ceo: ["workItems", "ceo", "finance", "datahub", "companyHub", "clients", "people", "approvals"],
  v63_mgr: ["companyHub", "clients", "approvals"],
  v63_staff: ["companyHub", "clients"],
  v63_fin: ["finance", "companyHub", "clients"],
  v63_ppl: ["companyHub", "people"],
};

const PAIR = /\('(v63_\w+)', '([\w.]+)'\)/g;
/** Cặp (vai, khoá) bị xoá / được thêm bởi file OGS-186 (bước 1: commercial_ops.view; bước 2: finance.%; bước 3: VALUES; bước 4: INSERT). */
function sql186(): { removed: Set<string>; added: Set<string>; step3: string[]; step4: string[] } {
  const c = code(SQL_186);
  const insertAt = c.indexOf("INSERT INTO");
  // Bước 3 = khối VALUES đầu tiên (bước 1–2 dùng IN (…), không tính).
  const step3 = [...c.slice(c.indexOf("(VALUES"), insertAt).matchAll(PAIR)].map((m) => `${m[1]} ${m[2]}`);
  const step4 = [...c.slice(insertAt).matchAll(PAIR)].map((m) => `${m[1]} ${m[2]}`);
  const removed = new Set(step3);
  removed.add("v63_ceo commercial_ops.view").add("v63_fin commercial_ops.view");
  for (const role of ["v63_mgr", "v63_staff"]) for (const p of PERMISSIONS) if (p.key.startsWith("finance.")) removed.add(`${role} ${p.key}`);
  return { removed, added: new Set(step4), step3, step4 };
}

test("OGS-186: V63_ROLE_GRANTS đúng bảng 8 cột — ô ✓ khi vai có khoá vào phân hệ của cột", () => {
  for (const role of V63_BASE_ROLES) {
    const key = v63RoleKey(role);
    const keys = new Set<string>(V63_ROLE_GRANTS[key]);
    const on = V63_MATRIX_COLUMNS.filter((c) => c.anyOf.some((k) => keys.has(k))).map((c) => c.key);
    assert.deepEqual(on, [...TABLE_186[key]], key);
  }
  // Manager / Staff không còn khoá nào bắt đầu bằng finance.
  for (const key of ["v63_mgr", "v63_staff"] as const) assert.ok(!V63_ROLE_GRANTS[key].some((k) => k.startsWith("finance.")), key);
  // Khoá commercial_ops.view vẫn trong danh mục (không bị app tự xoá khỏi vai trò cũ / quyền cấp riêng).
  assert.ok(PERMISSIONS.some((p) => p.key === "commercial_ops.view"));
});

test("OGS-186: catalog — Giá trị HĐ, Cấp mã PRJ thuộc Clients; nhóm Nhân sự gộp vào People", () => {
  const moduleOf = (k: string) => PERMISSIONS.find((p) => p.key === k)?.module;
  assert.equal(moduleOf("contract.value.view"), "clients");
  assert.equal(moduleOf("prj.issue"), "clients");
  for (const k of ["hr.view", "hr.manage", "hr.salary", "people.view"]) assert.equal(moduleOf(k), "people", k);
  assert.ok(!PERMISSIONS.some((p) => (p.module as string) === "hr"));
});

test("OGS-186: file SQL chỉ sửa role_permission của role v63_*, chạy lại an toàn, không BEGIN / COMMIT", () => {
  const c = code(SQL_186);
  assert.doesNotMatch(c, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(c, /^\s*\\/m);
  assert.doesNotMatch(c, /\b(UPDATE|DROP|TRUNCATE|ALTER|CREATE)\b/i);
  for (const m of c.matchAll(/(DELETE FROM|INSERT INTO) "(\w+)"/g)) assert.equal(m[2], "role_permission", m[0]);
  assert.equal((c.match(/INSERT INTO/g) ?? []).length, (c.match(/ON CONFLICT DO NOTHING;/g) ?? []).length);
  // Mọi lệnh chỉ chạm role hệ thống (isSystem, không isAdmin) có key v63_*.
  const stmts = c.split(";").filter((x) => /\b(DELETE|INSERT)\b/.test(x));
  assert.equal(stmts.length, 4);
  for (const st of stmts) assert.match(st, /r\."isSystem" = true AND r\."isAdmin" = false/);
  for (const m of c.matchAll(/'(v63_\w+)'/g)) assert.ok((V63_ROLES.map(v63RoleKey) as string[]).includes(m[1]), m[1]);
  assert.doesNotMatch(c, /user_permissions|"user"/);
});

test("OGS-186: file SQL gỡ khoá ở ô –, cấp khoá ở ô ✓ đúng bảng 8 cột", () => {
  const { step3, step4 } = sql186();
  const expectedRemove: string[] = [];
  const expectedAdd: string[] = [];
  for (const role of V63_BASE_ROLES) {
    const key = v63RoleKey(role);
    for (const col of V63_MATRIX_COLUMNS) {
      if (TABLE_186[key].includes(col.key)) {
        // Ô ✓: cấp khoá vào phân hệ mà bảng quyền chuẩn có (vd Duyệt việc: CEO = duyệt cuối, Manager = duyệt để trình).
        for (const k of col.anyOf) if ((V63_ROLE_GRANTS[key] as readonly string[]).includes(k)) expectedAdd.push(`${key} ${k}`);
      } else {
        // Ô –: gỡ mọi khoá vào phân hệ (trừ companyHub.manage — không ô – nào ở cột Company Hub).
        for (const k of col.anyOf) expectedRemove.push(`${key} ${k}`);
      }
    }
  }
  assert.deepEqual([...step3].sort(), expectedRemove.sort());
  assert.deepEqual([...step4].sort(), expectedAdd.sort());
  // Bước 1: gỡ commercial_ops.view đúng 2 vai CEO / Finance.
  const c = code(SQL_186);
  assert.match(c, /r\."key" IN \('v63_ceo', 'v63_fin'\)\s+AND p\."key" = 'commercial_ops\.view'/);
  assert.match(c, /r\."key" IN \('v63_mgr', 'v63_staff'\)\s+AND p\."key" LIKE 'finance\.%'/);
});

test("OGS-186: file quay lui ở prisma/sql/manual, chỉ trả commercial_ops.view cho CEO / Finance V6.3", () => {
  const c = code(ROLLBACK_186);
  assert.doesNotMatch(c, /\b(DELETE|UPDATE|DROP|TRUNCATE|ALTER)\b/i);
  const pairs = [...c.matchAll(PAIR)].map((m) => `${m[1]} ${m[2]}`).sort();
  assert.deepEqual(pairs, ["v63_ceo commercial_ops.view", "v63_fin commercial_ops.view"]);
  assert.match(c, /INSERT INTO "role_permission"/);
  assert.match(c, /ON CONFLICT DO NOTHING;/);
});

// ---------- OGS-226: vai gộp Tài chính & Nhân sự ----------

test("OGS-226: vai gộp v63_finppl = quyền Finance + People (không thêm, không thiếu), có trong SYSTEM_ROLES", () => {
  assert.ok(V63_ROLES.includes("finppl"));
  assert.ok(SYSTEM_ROLES.some((r) => r.key === "v63_finppl" && !r.isAdmin));
  const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])].sort();
  assert.deepEqual([...V63_ROLE_GRANTS.v63_finppl].sort(), union(V63_ROLE_GRANTS.v63_fin, V63_ROLE_GRANTS.v63_ppl));
  assert.deepEqual([...DEFAULT_ROLE_GRANTS.v63_finppl].sort(), union(DEFAULT_ROLE_GRANTS.v63_fin, DEFAULT_ROLE_GRANTS.v63_ppl));
  // Không có quyền riêng của CEO (Tổng quan CEO, cấp lương, sửa bảng phân quyền…).
  for (const k of ["ceo.overview", "ceo.view", "users.salary_grant", "hr.salary", "roles.manage", "datahub.view"] as const) {
    assert.equal(can("v63_finppl", k), false, k);
  }
});

test("OGS-226: vai gộp có quyền của từng vai đơn; Finance riêng vẫn không có quyền People và ngược lại", () => {
  for (const k of DEFAULT_ROLE_GRANTS.v63_fin) assert.ok(can("v63_finppl", k), `fin ${k}`);
  for (const k of DEFAULT_ROLE_GRANTS.v63_ppl) assert.ok(can("v63_finppl", k), `ppl ${k}`);
  for (const k of ["people.view", "hr.manage", "users.edit", "ot.report"] as const) assert.equal(can("v63_fin", k), false, k);
  for (const k of ["finance.view", "finance.manage", "clients.view", "finance.recon.view"] as const) assert.equal(can("v63_ppl", k), false, k);
});

// ---------- OGS-272: bỏ vai Sales & Operation, gộp vào Quản lý kinh doanh ----------

const SQL_272 = readFileSync(join(root, "prisma/sql/2026-12-26-ogs272-quyen-quan-ly-kinh-doanh.sql"), "utf8");
const M272 = "prisma/sql/manual/2026-12-26-ogs272-";
const PREVIEW_272 = readFileSync(join(root, `${M272}0-xem-truoc.sql`), "utf8");
const UP_272 = readFileSync(join(root, `${M272}1-doi-vai.sql`), "utf8");
const DOWN_272 = readFileSync(join(root, `${M272}1-doi-vai-rollback.sql`), "utf8");

test("OGS-272: không còn vai Sales & Operation ở danh sách vai, SYSTEM_ROLES, bảng quyền mặc định", () => {
  assert.ok(!(V63_ROLES as readonly string[]).includes("salesops"));
  assert.ok(!SYSTEM_ROLES.some((r) => r.key === "v63_salesops"));
  assert.equal(DEFAULT_ROLE_GRANTS.v63_salesops, undefined);
  assert.ok(!Object.keys(V63_ROLE_GRANTS).includes("v63_salesops"));
});

test("OGS-272 AC3: Quản lý kinh doanh = quyền cũ + Vận hành thương mại (xem + sửa); không Gửi OT; quyền khác không đổi", () => {
  assert.deepEqual([...V63_MGR_EXTRA_GRANTS].sort(), ["commerce.manage", "commerce.view"]);
  assert.deepEqual([...DEFAULT_ROLE_GRANTS.v63_mgr].sort(), [...V63_ROLE_GRANTS.v63_mgr, ...V63_OT_GRANTS.v63_mgr, ...V63_MGR_EXTRA_GRANTS].sort());
  for (const k of ["commerce.view", "commerce.manage", "ot.approve", "task.approve_submit", "client.create", "brand.create"] as const) {
    assert.ok(can("v63_mgr", k), k);
  }
  // Thiên An 26/12: Quản lý không Gửi OT.
  for (const k of ["ot.submit", "finance.view", "people.view", "ceo.overview", "clients.view_all", "goals.view", "products.view", "ot.report"] as const) {
    assert.equal(can("v63_mgr", k), false, k);
  }
  // Nhân viên kinh doanh không đổi (không có Vận hành thương mại).
  assert.equal(can("v63_staff", "commerce.view"), false);
});

test("OGS-272: file SQL tự chạy chỉ thêm đúng 2 quyền Vận hành thương mại cho v63_mgr, chạy lại an toàn, không BEGIN / COMMIT", () => {
  const c = code(SQL_272);
  assert.doesNotMatch(c, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(c, /^\s*\\/m);
  assert.doesNotMatch(c, /\b(UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/i);
  assert.equal((c.match(/INSERT INTO "role_permission"/g) ?? []).length, 1);
  assert.equal((c.match(/INSERT INTO/g) ?? []).length, (c.match(/ON CONFLICT DO NOTHING;/g) ?? []).length);
  const pairs = [...c.matchAll(PAIR)].map((m) => `${m[1]} ${m[2]}`).sort();
  assert.deepEqual(pairs, V63_MGR_EXTRA_GRANTS.map((k) => `v63_mgr ${k}`).sort());
  assert.match(c, /r\."isSystem" = true AND r\."isAdmin" = false/);
  assert.match(c, /'ogs272' \|\| substr\(md5\(r\."id" \|\| ':' \|\| p\."id"\), 1, 20\)/);
});

test("OGS-272: file 0 chỉ đọc; file 1 đổi vai trong 1 giao dịch, ghi danh sách vào audit_log; quay lui gỡ đúng dòng đã thêm", () => {
  const preview = code(PREVIEW_272);
  assert.doesNotMatch(preview, /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|BEGIN|COMMIT)\b/i);
  assert.match(preview, /v63_salesops/);
  assert.match(preview, /'v63_salesops', 'v63_mgr'/);

  const up = code(UP_272);
  assert.match(up, /^BEGIN;/m);
  assert.match(up, /^COMMIT;/m);
  assert.match(up, /UPDATE "user" SET "v63_role" = 'mgr'/);
  assert.match(up, /DELETE FROM "user_role_assignment" WHERE "userId" = v_row\.id AND "roleId" = v_salesops/);
  assert.match(up, /ON CONFLICT \("userId", "roleId"\) DO NOTHING/);
  assert.match(up, /'source', 'OGS-272'/);
  // Cùng id với file tự chạy → chạy file nào trước cũng chỉ thêm 1 lần; quay lui gỡ đúng các dòng này.
  assert.match(up, /'ogs272' \|\| substr\(md5\(v_mgr \|\| ':' \|\| p\."id"\), 1, 20\)/);
  for (const k of V63_MGR_EXTRA_GRANTS) assert.match(up, new RegExp(`'${k.replace(".", "\\.")}'`), k);
  // Thiên An 26/12: Quản lý không Gửi OT — file tự chạy và file 1 không thêm ot.submit.
  assert.doesNotMatch(up, /'ot\.submit'/);
  assert.doesNotMatch(code(SQL_272), /'ot\.submit'/);
  // Không xoá role v63_salesops, không đổi luật kiểm cột, không gỡ role cũ.
  assert.doesNotMatch(up, /DELETE FROM "role"\b|DELETE FROM "role_permission"|ALTER TABLE|'sale'|'operation'/);

  const down = code(DOWN_272);
  assert.match(down, /^BEGIN;/m);
  assert.match(down, /"after"->>'source' = 'OGS-272'/);
  assert.match(down, /rp\."id" = 'ogs272' \|\| substr\(md5\(v_mgr \|\| ':' \|\| p\."id"\), 1, 20\)/);
  assert.doesNotMatch(down, /DELETE FROM "role"\b|ALTER TABLE/);
});
