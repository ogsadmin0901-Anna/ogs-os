import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  V63_BASE_ROLES,
  V63_ROLES,
  isV63Role,
  isV63RoleKey,
  parseV63Role,
  v63CurrentRole,
  v63GroupRoleKeys,
  v63HasRole,
  v63RetiredRoleKeyTarget,
  v63RoleKeysWith,
  v63RoleParts,
  v63RolesWith,
  v63RoleSyncPlan,
} from "./v63-model";
import { accountMenuItems, attendanceTabAllowed, canOpenMyTeam, feedbackTabAllowed } from "@/lib/app-shell/v63-frame-model";
import { approveLevelOf, canLockOtPeriod, canSubmitOt, canViewOtReport } from "@/lib/attendance/ot-model";
import { canOpenFinanceHome } from "@/lib/finance/finance-home-model";
import { allowedAreas } from "@/lib/tasks/task-area-model";
import { viewGroupsOf } from "@/lib/tasks/work-view-model";
import { DEFAULT_ROLE_GRANTS, type PermissionKey } from "./catalog";

// OGS-226: vai gộp Tài chính & Nhân sự (finppl) — 1 hàm dùng chung v63HasRole, qua được mọi chỗ kiểm vai Finance / People; file SQL chạy tay.
// OGS-226 v2: vai Sales & Operation (salesops) dựng trên Nhân viên kinh doanh. OGS-272 bỏ vai này: mã cũ tính như Quản lý kinh doanh.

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
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["finance", "people"]);
});

test("AC5: vai đơn vẫn bị chặn ở phần của vai kia như cũ", () => {
  assert.equal(canViewOtReport({ role: "fin", has: () => true }), false);
  assert.equal(canLockOtPeriod({ role: "fin", has: () => true }), false);
  assert.ok(!accountMenuItems("fin").includes("staff-accounts"));
  assert.equal(canOpenFinanceHome({ isAdmin: false, isSystem: false, roleKeys: ["v63_ppl"], canViewFinance: true }), false);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL", "GENERAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl"] }), ["PEOPLE", "INTERNAL", "GENERAL"]);
});

// ---------- File SQL chạy tay (prisma/sql/manual) ----------

const M = "prisma/sql/manual/2026-12-23-ogs226-";
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");

test("file SQL OGS-226: đủ file chạy + quay lui + xem trước, ở prisma/sql/manual (phát hành không tự chạy), không lệnh psql", () => {
  for (const f of [
    "0-xem-truoc",
    "1-vai-gop",
    "1-vai-gop-rollback",
    "1b-vai-salesops",
    "1b-vai-salesops-rollback",
    "2-gan-sang",
    "2-gan-sang-rollback",
    "3-quy-doi-vai-cu",
    "3-quy-doi-vai-cu-rollback",
  ]) {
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
  assert.match(up, /'ceo', 'mgr', 'staff', 'fin', 'ppl', 'finppl', 'salesops'\) AND "role"::text <> 'SYSTEM'/);
  assert.match(up, /'v63_finppl', 'Tài chính & Nhân sự \(V6\.3\)'/);
  assert.match(up, /s\."key" IN \('v63_fin', 'v63_ppl'\)/);
  assert.equal((up.match(/INSERT INTO/g) ?? []).length, (up.match(/ON CONFLICT( \("key"\))? DO NOTHING;/g) ?? []).length);
  const down = code(read(`${M}1-vai-gop-rollback.sql`));
  assert.ok(down.indexOf("RAISE EXCEPTION") < down.indexOf('DELETE FROM "role"'), "kiểm còn người giữ trước khi xoá");
  // Về 5 mã của OGS-166, giữ 'salesops' nếu vai Sales & Operation còn.
  assert.match(down, /v_codes TEXT := '''ceo'', ''mgr'', ''staff'', ''fin'', ''ppl''';/);
  assert.match(down, /"key" = 'v63_salesops'\) THEN\s+v_codes := v_codes \|\| ', ''salesops''';/);
});

test("file 1b: luật kiểm cột nhận salesops, tạo role v63_salesops, quyền = DB v63_staff + commerce / goals / products của sale, operation", () => {
  const up = code(read(`${M}1b-vai-salesops.sql`));
  assert.match(up, /'ceo', 'mgr', 'staff', 'fin', 'ppl', 'finppl', 'salesops'\) AND "role"::text <> 'SYSTEM'/);
  assert.match(up, /'v63_salesops', 'Kinh doanh & Vận hành \(V6\.3\)'/);
  assert.match(up, /s\."key" = 'v63_staff'/);
  assert.match(up, /s\."key" IN \('sale', 'operation'\)\s+AND \(p\."key" LIKE 'commerce\.%' OR p\."key" LIKE 'goals\.%' OR p\."key" LIKE 'products\.%'\)/);
  assert.equal((up.match(/INSERT INTO/g) ?? []).length, (up.match(/ON CONFLICT( \("key"\))? DO NOTHING;/g) ?? []).length);
  const down = code(read(`${M}1b-vai-salesops-rollback.sql`));
  assert.ok(down.indexOf("RAISE EXCEPTION") < down.indexOf('DELETE FROM "role"'), "kiểm còn người giữ trước khi xoá");
  assert.match(down, /"key" = 'v63_finppl'\) THEN\s+v_codes := v_codes \|\| ', ''finppl''';/);
});

test("file 2: gán Sang (sang.nhat) chỉ khi đang trống / Finance / People, không bot; ghi audit_log", () => {
  const up = read(`${M}2-gan-sang.sql`);
  assert.match(up, /v_username TEXT := 'sang\.nhat';/);
  assert.match(up, /NOT IN \('fin', 'ppl'\)/);
  assert.ok(up.indexOf("account_role = 'SYSTEM'") < up.indexOf('UPDATE "user"'));
  assert.match(up, /UPDATE "user" SET "v63_role" = 'finppl'/);
  assert.match(up, /INSERT INTO "audit_log"[\s\S]*'user\.v63_role\.set'/);
});

test("file 3 (bảng Anna duyệt v2): chỉ điền người đang trống vai V6.3; không đụng Admin, bot, CEO; không gỡ role cũ", () => {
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
  for (const rule of ["THEN 'finppl'", "THEN 'fin'", "THEN 'ppl'", "u.\"role\"::text = 'SALE' THEN 'salesops'", "u.\"role\"::text = 'OPERATION' THEN 'salesops'"]) {
    assert.ok(up.includes(rule) && preview.includes(rule), rule);
  }
  // OGS-226 v2: Sale / Operation → Sales & Operation (không còn → Nhân viên kinh doanh); cần role v63_salesops (file 1b) trước.
  assert.doesNotMatch(up, /THEN 'staff'/);
  assert.match(up, /NOT EXISTS \(SELECT 1 FROM "role" WHERE "key" = 'v63_salesops'\)/);
  // Kế toán / HR đứng trước Sale / Operation (spec mục 9: có cả hai → theo dòng Kế toán / HR).
  assert.ok(up.indexOf("THEN 'ppl'") < up.indexOf("THEN 'salesops'"));
});

test("file xem trước: có phần quyền Sales & Operation (B2) và danh sách cần Anna xem (E)", () => {
  const preview = read(`${M}0-xem-truoc.sql`);
  assert.match(preview, /── B2\. Vai Sales & Operation/);
  assert.match(preview, /── E\. CẦN ANNA XEM/);
  assert.match(preview, /CEO cũ nhưng chưa có vai CEO V6\.3/);
  assert.match(preview, /Có cả Sale \/ Operation và Kế toán \/ HR/);
});

// ---------- OGS-272: bỏ vai Sales & Operation → Quản lý kinh doanh ----------

test("OGS-272: salesops không còn chọn / gán được; mã cũ ở cột v63_role đọc thành mgr", () => {
  assert.equal(isV63Role("salesops"), false);
  assert.equal(parseV63Role("salesops"), "mgr");
  assert.equal(v63CurrentRole("salesops"), "mgr");
  assert.equal(v63CurrentRole("staff"), "staff");
  assert.equal(v63CurrentRole(null), null);
  assert.deepEqual(v63RoleParts("salesops"), ["mgr"]);
  assert.ok(v63HasRole("salesops", "mgr"));
  for (const r of ["ceo", "staff", "fin", "ppl", "finppl"] as const) assert.equal(v63HasRole("salesops", r), false, r);
  // Truy vấn theo cột / theo role được gán: Quản lý kinh doanh gồm cả mã cũ.
  assert.deepEqual(v63RolesWith("mgr"), ["mgr", "salesops"]);
  assert.deepEqual(v63RolesWith("staff"), ["staff"]);
  assert.deepEqual(v63RoleKeysWith("mgr"), ["v63_mgr", "v63_salesops"]);
  assert.deepEqual(v63RoleKeysWith("staff"), ["v63_staff"]);
});

test("OGS-272: role v63_salesops vẫn là role V6.3 — đổi vai gỡ được, cộng quyền của v63_mgr; role cũ Sale / Operation không đụng", () => {
  assert.ok(isV63RoleKey("v63_salesops"));
  assert.equal(isV63RoleKey("sale"), false);
  assert.equal(v63RetiredRoleKeyTarget("v63_salesops"), "v63_mgr");
  assert.equal(v63RetiredRoleKeyTarget("v63_mgr"), null);
  assert.equal(v63RetiredRoleKeyTarget("sale"), null);
  assert.deepEqual(v63RoleSyncPlan(["sale", "operation", "v63_salesops"], "mgr"), { remove: ["v63_salesops"], add: ["v63_mgr"] });
  // Vừa có v63_salesops vừa có v63_mgr → không gán trùng.
  assert.deepEqual(v63RoleSyncPlan(["v63_salesops", "v63_mgr"], "mgr"), { remove: ["v63_salesops"], add: [] });
  assert.deepEqual(v63GroupRoleKeys(["v63_salesops", "sale"]), ["v63_salesops"]);
});

test("OGS-272 AC5: người còn mã cũ salesops (chưa chạy SQL) qua mọi chỗ kiểm như Quản lý kinh doanh", () => {
  const role = parseV63Role("salesops");
  assert.equal(attendanceTabAllowed("ot-approve", role), true);
  assert.equal(attendanceTabAllowed("report", role), false);
  assert.equal(approveLevelOf({ role, has: has("mgr") }), "mgr");
  // Quản lý kinh doanh không Gửi OT (Thiên An 26/12) — có khoá ot.submit cũng không gửi được.
  assert.equal(canSubmitOt({ role, has: has("mgr") }), false);
  assert.equal(canSubmitOt({ role, has: () => true }), false);
  assert.equal(attendanceTabAllowed("my-ot", role), false);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_salesops"] }), ["manager"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_salesops", "operation", "sale"] }), ["manager"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_salesops"] }), ["CLIENTS", "INTERNAL", "GENERAL"]);
  assert.equal(canOpenFinanceHome({ isAdmin: false, isSystem: false, roleKeys: ["v63_salesops"], canViewFinance: true }), false);
  assert.deepEqual(accountMenuItems(role), accountMenuItems("mgr"));
  assert.equal(canOpenMyTeam(role), canOpenMyTeam("mgr"));
});

// ---------- OGS-226 P4: bỏ vai cũ (phương án A) ----------

test("AC7: nhóm vai chỉ đọc vai V6.3 — vai cũ đi kèm không thêm / bớt nhóm; CEO cũ không còn là CEO; Admin vẫn như CEO", () => {
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_fin", "accountant"] }), ["finance"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_ppl", "hr", "hr_admin"] }), ["people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_finppl", "operation"] }), ["finance", "people"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["ceo"] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["v63_ceo", "ceo"] }), ["ceo"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: true, roleKeys: ["dev"] }), ["ceo"]);
  // Chưa có vai V6.3 (Dev, QA, vai tự tạo): như trước — Staff.
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: ["dev"] }), ["staff"]);
  assert.deepEqual(viewGroupsOf({ isAdmin: false, roleKeys: [] }), ["staff"]);
});

test("AC7: không còn mã nguồn kiểm theo tên vai cũ (ceo / accountant / hr_admin / sale / operation) ở các luật nhóm vai", () => {
  for (const f of ["src/lib/tasks/task-area-model.ts", "src/lib/task-approval-model.ts", "src/lib/finance/finance-home-model.ts"]) {
    const src = read(f).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    // Không còn danh sách key role cũ (["ceo", …], "accountant", "hr_admin"…) — vai V6.3 lấy qua v63RoleKeysWith("ceo") thì được.
    assert.doesNotMatch(src, /(\[|, )"(ceo|accountant|hr_admin|hr|finance|sale|operation)"/, f);
  }
  assert.match(read("src/lib/rbac/role-admin-model.ts"), /export const CEO_ROLE_KEYS: readonly string\[\] = \["v63_ceo"\];/);
});
