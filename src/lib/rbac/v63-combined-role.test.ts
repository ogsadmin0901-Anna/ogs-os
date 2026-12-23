import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { V63_BASE_ROLES, V63_ROLES, isV63Role, parseV63Role, v63HasRole, v63RoleKeysWith, v63RoleParts, v63RolesWith, v63RoleSyncPlan } from "./v63-model";
import { accountMenuItems, attendanceTabAllowed, canOpenMyTeam, feedbackTabAllowed } from "@/lib/app-shell/v63-frame-model";
import { approveLevelOf, canLockOtPeriod, canViewOtReport } from "@/lib/attendance/ot-model";
import { canOpenFinanceHome } from "@/lib/finance/finance-home-model";
import { allowedAreas } from "@/lib/tasks/task-area-model";
import { viewGroupsOf } from "@/lib/tasks/work-view-model";
import { DEFAULT_ROLE_GRANTS, type PermissionKey } from "./catalog";

// OGS-226: vai gộp Tài chính & Nhân sự (finppl) — 1 hàm dùng chung v63HasRole, qua được mọi chỗ kiểm vai Finance / People; file SQL chạy tay.

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const has = (role: string) => {
  const keys = new Set<string>(DEFAULT_ROLE_GRANTS[`v63_${role}`] ?? []);
  return (p: PermissionKey) => keys.has(p);
};

test("mã vai gộp: hợp lệ ở cột v63_role (≤ 10 ký tự), gồm Finance + People", () => {
  assert.equal(parseV63Role("finppl"), "finppl");
  assert.ok(isV63Role("finppl"));
  assert.deepEqual([...V63_ROLES], [...V63_BASE_ROLES, "finppl"]);
  for (const r of V63_ROLES) assert.ok(r.length <= 10, r);
  assert.deepEqual(v63RoleParts("finppl"), ["fin", "ppl"]);
  assert.deepEqual(v63RoleParts("fin"), ["fin"]);
  assert.deepEqual(v63RoleParts(null), []);
  assert.deepEqual(v63RoleParts("lạ"), []);
});

test("v63HasRole: vai gộp tính là có Finance và People; vai đơn không tính là có vai kia; không ai 'là' vai gộp trừ chính nó", () => {
  assert.ok(v63HasRole("finppl", "fin") && v63HasRole("finppl", "ppl") && v63HasRole("finppl", "finppl"));
  for (const r of ["ceo", "mgr", "staff"] as const) assert.equal(v63HasRole("finppl", r), false, r);
  assert.equal(v63HasRole("fin", "ppl"), false);
  assert.equal(v63HasRole("ppl", "fin"), false);
  assert.equal(v63HasRole("fin", "finppl"), false);
  assert.equal(v63HasRole(null, "fin"), false);
  assert.deepEqual(v63RolesWith("fin"), ["fin", "finppl"]);
  assert.deepEqual(v63RolesWith("ppl"), ["ppl", "finppl"]);
  assert.deepEqual(v63RolesWith("ceo"), ["ceo"]);
  assert.deepEqual(v63RoleKeysWith("ppl"), ["v63_ppl", "v63_finppl"]);
});

test("đồng bộ gán vai: đổi sang vai gộp gỡ v63_fin, thêm v63_finppl; role cũ không đụng", () => {
  assert.deepEqual(v63RoleSyncPlan(["operation", "v63_fin"], "finppl"), { remove: ["v63_fin"], add: ["v63_finppl"] });
  assert.deepEqual(v63RoleSyncPlan(["v63_finppl"], "fin"), { remove: ["v63_finppl"], add: ["v63_fin"] });
});

test("AC5: vai gộp qua mọi chỗ kiểm vai Finance và People (OT, Chấm công, menu Tài khoản, Trang chủ Tài chính, Không gian việc)", () => {
  // People: OT báo cáo / khoá kỳ / cấp duyệt HR, tab Chấm công, Quản lý tài khoản nhân viên.
  assert.ok(canViewOtReport({ role: "finppl", has: has("finppl") }));
  assert.ok(canLockOtPeriod({ role: "finppl", has: has("finppl") }));
  assert.equal(approveLevelOf({ role: "finppl", has: has("finppl") }), "hr");
  assert.ok(attendanceTabAllowed("report", "finppl") && attendanceTabAllowed("ot-approve", "finppl"));
  assert.ok(!attendanceTabAllowed("my-ot", "finppl"));
  assert.ok(accountMenuItems("finppl").includes("staff-accounts"));
  assert.ok(!accountMenuItems("finppl").includes("company-settings"));
  assert.equal(canOpenMyTeam("finppl"), false);
  assert.equal(feedbackTabAllowed("admin", "finppl"), false);
  // Finance: Trang chủ Tài chính (API /api/v1/finance-home dùng cùng luật), Không gian việc Finance.
  assert.ok(canOpenFinanceHome({ isAdmin: false, isSystem: false, roleKeys: ["v63_finppl"], canViewFinance: true }));
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["finance", "people"]);
});

test("AC5: vai đơn vẫn bị chặn ở phần của vai kia như cũ", () => {
  assert.equal(canViewOtReport({ role: "fin", has: () => true }), false);
  assert.equal(canLockOtPeriod({ role: "fin", has: () => true }), false);
  assert.ok(!accountMenuItems("fin").includes("staff-accounts"));
  assert.equal(canOpenFinanceHome({ isAdmin: false, isSystem: false, roleKeys: ["v63_ppl"], canViewFinance: true }), false);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl"] }), ["PEOPLE", "INTERNAL"]);
});

// ---------- File SQL chạy tay (prisma/sql/manual) ----------

const M = "prisma/sql/manual/2026-12-23-ogs226-";
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");

test("file SQL OGS-226: đủ file chạy + quay lui + xem trước, ở prisma/sql/manual (phát hành không tự chạy), không lệnh psql", () => {
  for (const f of ["0-xem-truoc", "1-vai-gop", "1-vai-gop-rollback", "2-gan-sang", "2-gan-sang-rollback", "3-quy-doi-vai-cu", "3-quy-doi-vai-cu-rollback"]) {
    const sql = read(`${M}${f}.sql`);
    assert.doesNotMatch(sql, /^\\/m, f);
    assert.doesNotMatch(code(sql), /ALTER TYPE|DROP COLUMN|ADD COLUMN|DROP TABLE/i, `${f}: không đổi cấu trúc bảng`);
    if (f !== "0-xem-truoc") {
      assert.match(sql, /^BEGIN;$/m, f);
      assert.match(sql, /^COMMIT;$/m, f);
    }
  }
});

test("file xem trước chỉ đọc", () => {
  assert.doesNotMatch(code(read(`${M}0-xem-truoc.sql`)), /\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/i);
});

test("file 1: luật kiểm cột nhận finppl, tạo role v63_finppl, quyền = quyền DB của v63_fin + v63_ppl; quay lui chặn khi còn người giữ", () => {
  const up = code(read(`${M}1-vai-gop.sql`));
  assert.match(up, /'ceo', 'mgr', 'staff', 'fin', 'ppl', 'finppl'\) AND "role"::text <> 'SYSTEM'/);
  assert.match(up, /'v63_finppl', 'Tài chính & Nhân sự \(V6\.3\)'/);
  assert.match(up, /s\."key" IN \('v63_fin', 'v63_ppl'\)/);
  assert.equal((up.match(/INSERT INTO/g) ?? []).length, (up.match(/ON CONFLICT( \("key"\))? DO NOTHING;/g) ?? []).length);
  const down = code(read(`${M}1-vai-gop-rollback.sql`));
  assert.ok(down.indexOf("RAISE EXCEPTION") < down.indexOf('DELETE FROM "role"'), "kiểm còn người giữ trước khi xoá");
  assert.match(down, /'ceo', 'mgr', 'staff', 'fin', 'ppl'\) AND "role"::text <> 'SYSTEM'/);
});

test("file 2: gán Sang (sang.nhat) chỉ khi đang trống / Finance / People, không bot; ghi audit_log", () => {
  const up = read(`${M}2-gan-sang.sql`);
  assert.match(up, /v_username TEXT := 'sang\.nhat';/);
  assert.match(up, /NOT IN \('fin', 'ppl'\)/);
  assert.ok(up.indexOf("account_role = 'SYSTEM'") < up.indexOf('UPDATE "user"'));
  assert.match(up, /UPDATE "user" SET "v63_role" = 'finppl'/);
  assert.match(up, /INSERT INTO "audit_log"[\s\S]*'user\.v63_role\.set'/);
});

test("file 3 (chờ Anna duyệt): chỉ điền người đang trống vai V6.3; không đụng Admin, bot, CEO; không gỡ role cũ", () => {
  const up = code(read(`${M}3-quy-doi-vai-cu.sql`));
  assert.match(up, /u\."v63_role" IS NULL/);
  assert.match(up, /u\."role"::text NOT IN \('SYSTEM', 'ADMIN'\)/);
  assert.match(up, /NOT ro\.has_admin_role/);
  assert.match(up, /NOT \(ro\.keys && ARRAY\['ceo', 'v63_ceo'\]::text\[\]\)/);
  // Chỉ gỡ role v63_* (không gỡ role cũ).
  for (const m of up.matchAll(/DELETE FROM "user_role_assignment"[\s\S]*?;/g)) assert.match(m[0], /'v63_ceo', 'v63_mgr'/);
  assert.match(up, /'source', 'OGS-226'/);
  // Cùng bảng quy đổi với file xem trước.
  const preview = code(read(`${M}0-xem-truoc.sql`));
  for (const rule of ["THEN 'finppl'", "THEN 'fin'", "THEN 'ppl'", "u.\"role\"::text = 'SALE' THEN 'staff'", "u.\"role\"::text = 'OPERATION' THEN 'staff'"]) {
    assert.ok(up.includes(rule) && preview.includes(rule), rule);
  }
});
