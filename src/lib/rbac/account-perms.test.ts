// node:test — chạy: npx tsx --test src/lib/rbac/account-perms.test.ts
// OGS-168 mục 8: quyền quản lý tài khoản / cấp quyền lương / hàng chờ phân công lại theo CEO · People (v63_ppl) · Admin ·
// người có quyền Users cũ · vai trò khác. + quyền lương bật riêng + file SQL cấp quyền / chuyển dữ liệu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS, PERMISSIONS, type PermissionKey } from "./catalog";
import { effectiveKeys, hasPermission, type UserGrants } from "./permission-model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const role = (key: string): UserGrants => ({ isAdmin: false, isSystem: false, keys: new Set(DEFAULT_ROLE_GRANTS[key]) });
const ADMIN: UserGrants = { isAdmin: true, isSystem: false, keys: new Set() };
/** Vai trò tuỳ chỉnh được cấp quyền Users kiểu cũ (trước OGS-168). */
const OLD_USERS: UserGrants = { isAdmin: false, isSystem: false, keys: new Set(["users.view", "users.create", "users.edit", "users.delete"]) };

const MANAGE = ["users.view", "users.create", "users.edit", "users.role"] as const satisfies readonly PermissionKey[];

test("CEO (vai trò cũ và V6.3 v63_ceo): xem / thêm / đổi vai trò / khóa, cấp quyền lương, xử lý hàng chờ, xem lương", () => {
  for (const r of ["ceo", "v63_ceo"]) {
    for (const k of [...MANAGE, "users.salary_grant", "users.reassign", "hr.salary", "roles.manage"] as const) {
      assert.equal(hasPermission(role(r), k), true, `${r} ${k}`);
    }
  }
});

test("People = vai trò V6.3 v63_ppl (Anna 19/12): quản lý tài khoản + hàng chờ, KHÔNG cấp quyền lương, không xem lương", () => {
  const people = role("v63_ppl");
  for (const k of [...MANAGE, "users.reassign"] as const) assert.equal(hasPermission(people, k), true, k);
  for (const k of ["users.salary_grant", "hr.salary", "roles.manage"] as const) assert.equal(hasPermission(people, k), false, k);
});

test("HR Admin cũ không còn là People: không quản lý tài khoản / hàng chờ (như trước OGS-168)", () => {
  assert.deepEqual(DEFAULT_ROLE_GRANTS.hr_admin, ["hr.manage", "companyHub.view"]);
  for (const k of [...MANAGE, "users.reassign", "users.salary_grant"] as const) assert.equal(hasPermission(role("hr_admin"), k), false, k);
});

test("Admin: mọi quyền tài khoản + hàng chờ, KHÔNG cấp quyền lương (quyền chỉ gán)", () => {
  for (const k of [...MANAGE, "users.reassign", "users.delete"] as const) assert.equal(hasPermission(ADMIN, k), true, k);
  assert.equal(EXPLICIT_ONLY_PERMISSIONS.has("users.salary_grant"), true);
  assert.equal(hasPermission(ADMIN, "users.salary_grant"), false);
});

test("người có quyền Users cũ: giữ như cũ, không thấy hàng chờ, không cấp quyền lương", () => {
  for (const k of ["users.view", "users.create", "users.edit", "users.delete"] as const) assert.equal(hasPermission(OLD_USERS, k), true, k);
  assert.equal(hasPermission(OLD_USERS, "users.reassign"), false);
  assert.equal(hasPermission(OLD_USERS, "users.salary_grant"), false);
});

test("AC5: vai trò khác không có chức năng nào của tài khoản / hàng chờ / cấp lương", () => {
  for (const key of ["qa", "dev", "sale", "operation", "hr", "hr_admin", "accountant", "v63_mgr", "v63_staff", "v63_fin"]) {
    for (const k of [...MANAGE, "users.reassign", "users.salary_grant"] as const) {
      assert.equal(hasPermission(role(key), k), false, `${key} ${k}`);
    }
  }
});

test("chỉ vai trò CEO mặc định mang quyền cấp lương; bot không bao giờ có", () => {
  const holders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, keys]) => keys.includes("users.salary_grant"))
    .map(([key]) => key);
  assert.deepEqual(holders, ["ceo", "v63_ceo"]);
  assert.equal(hasPermission({ isAdmin: false, isSystem: true, keys: new Set(["users.salary_grant"]) }, "users.salary_grant"), false);
});

test("AC2 / AC6: quyền xem lương = vai trò có hr.salary HOẶC CEO bật riêng; HR giữ quyền như cũ", () => {
  const dev = (salaryAccess: boolean): UserGrants => ({
    isAdmin: false,
    isSystem: false,
    keys: effectiveKeys(DEFAULT_ROLE_GRANTS.dev, { salaryAccess, isSystem: false }),
  });
  assert.equal(hasPermission(dev(false), "hr.salary"), false);
  assert.equal(hasPermission(dev(true), "hr.salary"), true);
  // Vai trò HR / CEO không cần cờ riêng (không ai mất quyền đang có).
  const hr: UserGrants = { isAdmin: false, isSystem: false, keys: effectiveKeys(DEFAULT_ROLE_GRANTS.hr, { salaryAccess: false, isSystem: false }) };
  assert.equal(hasPermission(hr, "hr.salary"), true);
  // Admin được bật riêng thì có (như được gán vai trò HR).
  const admin: UserGrants = { isAdmin: true, isSystem: false, keys: effectiveKeys([], { salaryAccess: true, isSystem: false }) };
  assert.equal(hasPermission(admin, "hr.salary"), true);
  // Bot: cờ riêng không cộng quyền.
  assert.equal(effectiveKeys([], { salaryAccess: true, isSystem: true }).has("hr.salary"), false);
});

const SQL_FILE = "prisma/sql/2026-12-19-ogs168-account-status.sql";

test("SQL OGS-168: chạy lại an toàn, chuyển dữ liệu cũ đúng luật, cấp đúng quyền thêm trong catalog", () => {
  const raw = read(SQL_FILE);
  const code = raw.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(raw, /^\s*\\/m, "không có lệnh psql");
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im, "không tự mở / đóng transaction");
  assert.doesNotMatch(code, /\b(DELETE|TRUNCATE|DROP\s+TABLE|DROP\s+COLUMN)\b/i);
  // Chuyển dữ liệu cũ: chỉ dòng còn PENDING; locked → LOCKED, còn lại → ACTIVE.
  assert.match(code, /UPDATE "user"\s+SET "account_status" = CASE WHEN "locked" THEN 'LOCKED'::"AccountStatus" ELSE 'ACTIVE'::"AccountStatus" END\s+WHERE "account_status" = 'PENDING';/);
  assert.match(code, /CREATE OR REPLACE FUNCTION ogs_user_account_status_sync\(\)/);
  assert.match(code, /DROP TRIGGER IF EXISTS "user_account_status_sync" ON "user";/);
  assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS "reassign_queue_pending_work_item_uq"/);
  assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS "reassign_queue_pending_subtask_uq"/);
  const inserts = code.match(/INSERT INTO/g) ?? [];
  assert.equal((code.match(/ON CONFLICT DO NOTHING;/g) ?? []).length, inserts.length);

  const pairs = [...code.matchAll(/\('(ceo|v63_ceo|v63_ppl|hr_admin)', '([\w.]+)'\)/g)].map((m) => [m[1], m[2]] as const);
  for (const [r, key] of pairs) assert.ok((DEFAULT_ROLE_GRANTS[r] as readonly string[]).includes(key), `${r} ${key} phải có trong catalog`);
  const of = (r: string) => pairs.filter(([x]) => x === r).map(([, k]) => k).sort();
  assert.deepEqual(of("hr_admin"), [], "HR Admin cũ không nhận quyền tài khoản");
  assert.deepEqual(of("v63_ppl"), ["users.create", "users.edit", "users.reassign", "users.role", "users.view"]);
  assert.deepEqual(of("ceo"), ["users.create", "users.edit", "users.reassign", "users.role", "users.salary_grant"]);
  assert.deepEqual(of("v63_ceo"), ["hr.salary", "roles.manage", "users.create", "users.edit", "users.reassign", "users.role", "users.salary_grant"]);
  assert.ok(SQL_FILE > "prisma/sql/2026-12-19-ogs166-v63-roles.sql", "chạy sau file tạo role v63_*");
  // Quyền được cấp có dòng tạo sẵn trong bảng permission, nhãn khớp catalog.
  const permRows = new Map([...code.matchAll(/\('([\w.]+)', '\w+', '([^']*)'\)/g)].map((m) => [m[1], m[2]]));
  for (const [, key] of pairs) {
    if (key.startsWith("users.")) assert.equal(permRows.get(key), PERMISSIONS.find((p) => p.key === key)?.label, key);
  }
});

test("bootstrap.sql giữ trigger đồng bộ + unique index hàng chờ (chạy lại mỗi lần phát hành)", () => {
  const sql = read("prisma/sql/bootstrap.sql");
  assert.match(sql, /CREATE TRIGGER "user_account_status_sync" BEFORE INSERT OR UPDATE OF "locked", "account_status", "role" ON "user"/);
  assert.match(sql, /"reassign_queue_pending_work_item_uq"\s+ON "reassign_queue" \("user_id", "work_item_id"\) WHERE "status" = 'PENDING'/);
  assert.match(sql, /"reassign_queue_pending_subtask_uq"\s+ON "reassign_queue" \("user_id", "subtask_id"\) WHERE "status" = 'PENDING'/);
});

test("máy chủ chặn: cấp lương kiểm users.salary_grant, khóa / mở khóa kiểm users.edit, hàng chờ kiểm users.reassign", () => {
  const src = read("src/actions/users.ts");
  assert.match(src, /^"use server";/);
  const body = (name: string) => {
    const start = src.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, name);
    return src.slice(start, src.indexOf("\n}\n", start));
  };
  assert.match(body("setSalaryAccess"), /if \(!\(await can\(session\.user\.id, "users\.salary_grant"\)\)\) throw new ActionError\(ACCOUNT_MSG\.salaryDenied\);/);
  assert.match(body("lockUser"), /await requirePermission\("users\.edit"\)/);
  assert.match(body("unlockUser"), /await requirePermission\("users\.edit"\)/);
  assert.match(body("listUsersForAdmin"), /await requirePermission\("users\.view"\)/);
  assert.match(body("getReassignQueue"), /await requireReassign\(\)/);
  assert.match(body("assignReassignItem"), /await requireReassign\(\)/);
  assert.match(src, /if \(!\(await can\(session\.user\.id, "users\.reassign"\)\)\) throw new ActionError\(ACCOUNT_MSG\.reassignDenied\);/);
  // Chống chiếm tài khoản: sửa user (đặt lại mật khẩu / tên đăng nhập) kiểm tài khoản CEO / có lương; chỉ Admin hoặc CEO được bỏ qua.
  assert.match(body("updateUser"), /await assertCanChangeLogin\(session, tx, target, validated\);/);
  assert.match(src, /const actorTrusted = isSystemAdmin\(session\) \|\| \(await can\(session\.user\.id, "users\.salary_grant"\)\);/);
  // API gọi lại đúng action (cùng kiểm quyền với màn hình).
  const routes: [string, string][] = [
    ["src/app/api/users/route.ts", "listUsersForAdmin()"],
    ["src/app/api/users/route.ts", "createUser("],
    ["src/app/api/users/[id]/role/route.ts", "changeUserRole("],
    ["src/app/api/users/[id]/lock/route.ts", "lockUser("],
    ["src/app/api/users/[id]/unlock/route.ts", "unlockUser("],
    ["src/app/api/users/[id]/permissions/salary/route.ts", "setSalaryAccess("],
    ["src/app/api/users/[id]/v63-role/route.ts", "setUserV63Role("],
    ["src/app/api/reassign-queue/route.ts", "getReassignQueue()"],
  ];
  for (const [rel, call] of routes) assert.ok(read(rel).includes(call), `${rel} → ${call}`);
});
