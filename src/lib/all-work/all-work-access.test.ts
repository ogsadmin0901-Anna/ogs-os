// node:test — chạy: node --import tsx --test src/lib/all-work/all-work-access.test.ts
// OGS-141: quyền "Xem tất cả việc" — CEO (vai trò) và Admin hệ thống có, nhân viên thường không; mọi lối vào màn mới kiểm quyền ở máy chủ
// TRƯỚC khi đọc dữ liệu; hàm kiểm "xem được việc" dùng chung không đổi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, PERMISSION_MODULES, type PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { APP_NAV_ITEMS, activeAppNavKey, visibleAppNav } from "@/lib/app-shell/app-nav-model";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const PERM: PermissionKey = "work_items.view_all";

const roleUser = (roleKey: string): UserGrants => ({ isAdmin: false, isSystem: false, keys: new Set(DEFAULT_ROLE_GRANTS[roleKey] ?? []) });
const ADMIN: UserGrants = { isAdmin: true, isSystem: false, keys: new Set() };

test("quyền có trong catalog + module; mặc định CHỈ vai trò CEO có", () => {
  const perm = PERMISSIONS.find((p) => p.key === PERM);
  assert.ok(perm);
  assert.ok(PERMISSION_MODULES.some((m) => m.key === perm.module));
  assert.ok(perm.label.length <= 160, "cột permission.label tối đa 160 ký tự");
  const holders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, grants]) => (grants as readonly string[]).includes(PERM))
    .map(([role]) => role);
  // OGS-166: vai trò CEO của V6.3 (v63_ceo) cũng có — cùng người CEO, gán theo cột Vai trò V6.3.
  assert.deepEqual(holders, ["ceo", "v63_ceo"]);
});

test("CEO (không Admin) và Admin hệ thống có quyền; nhân viên thường / HR / Kế toán không có", () => {
  assert.equal(hasPermission(roleUser("ceo"), PERM), true);
  assert.equal(hasPermission(ADMIN, PERM), true);
  for (const role of ["qa", "dev", "sale", "operation", "hr", "hr_admin", "accountant"]) {
    assert.equal(hasPermission(roleUser(role), PERM), false, role);
  }
});

test("menu: mục Tất cả việc chỉ hiện khi có quyền; URL /all-work sáng đúng mục", () => {
  const keys = (allWorkView: boolean | undefined) =>
    visibleAppNav({ ceoView: true, financeView: true, commerceView: true, companyHubView: true, allWorkView, projectsView: true, dataHubView: true, hrView: true }).map((i) => i.key);
  assert.ok(keys(true).includes("all-work"));
  assert.ok(!keys(false).includes("all-work"));
  assert.ok(!keys(undefined).includes("all-work"));
  assert.equal(APP_NAV_ITEMS.find((i) => i.key === "all-work")?.href, "/all-work");
  assert.equal(activeAppNavKey("/all-work", "assignee=none", []), "all-work");
  assert.equal(activeAppNavKey("/all-work/abc", "", []), "all-work");
});

test("cổng quyền: can(…, work_items.view_all); thiếu quyền → ActionError ở action, về Việc của tôi ở trang", () => {
  const src = read("src/lib/all-work/all-work-access.ts");
  assert.match(src, /ALL_WORK_PERMISSION: PermissionKey = "work_items\.view_all"/);
  assert.match(src, /return can\(session\.user\.id, ALL_WORK_PERMISSION\)/);
  assert.match(src, /if \(!\(await canViewAllWorkItems\(session\)\)\) throw new ActionError\(ALL_WORK_DENIED\)/);
  assert.match(src, /if \(!\(await canViewAllWorkItems\(session\)\)\) redirect\(MY_WORK_HREF\)/);
});

test("mọi server action của màn mới gọi requireAllWorkViewer ở dòng đầu", () => {
  const src = read("src/actions/all-work.ts");
  assert.match(src, /^"use server";/);
  const fns = [...src.matchAll(/export async function (\w+)\([^)]*\)[^\n]*\{\n\s*([^\n]+)/g)];
  assert.deepEqual(fns.map((m) => m[1]), ["getAllWork"]);
  for (const [, name, firstLine] of fns) assert.match(firstLine, /await requireAllWorkViewer\(\)/, `${name} phải kiểm quyền trước`);
});

test("2 trang (/all-work, /all-work/[itemId]) kiểm quyền trước khi nạp dữ liệu", () => {
  for (const [rel, loaders] of [
    ["src/app/(dashboard)/all-work/page.tsx", ["loadAllWorkPage(", "loadAllWorkOptions("]],
    ["src/app/(dashboard)/all-work/[itemId]/page.tsx", ["loadAllWorkDetail(", "allWorkViewerAccess("]],
  ] as const) {
    const src = read(rel);
    const gate = src.indexOf("await allWorkPageSession()");
    assert.ok(gate > 0, `${rel}: thiếu cổng quyền`);
    for (const l of loaders) assert.ok(src.indexOf(l, gate) > gate && src.indexOf(l) > gate, `${rel}: ${l} phải sau cổng quyền`);
  }
});

test("Toàn công ty ở Việc của tôi + thẻ Tổng quan CEO dùng cùng cổng quyền", () => {
  const scope = read("src/lib/my-work-scope.ts");
  assert.match(scope, /if \(!\(await canViewAllWorkItems\(session\)\)\) throw new ActionError\(MY_WORK_SCOPE_DENIED\)/);
  assert.doesNotMatch(scope, /isSystemAdmin/);
  const ceo = read("src/lib/ceo/ceo-queries.ts");
  assert.match(ceo, /canViewAllWorkItems\(session\)\.then\(\(ok\) => \(ok \? countUnassignedWork\(session\) : null\)\)/);
});

test("hàm kiểm 'xem được việc' dùng chung KHÔNG đổi (không biết gì về quyền mới)", () => {
  for (const rel of ["src/lib/work-item-access.ts", "src/lib/permissions.ts", "src/lib/authz.ts"]) {
    assert.doesNotMatch(read(rel), /view_all|canViewAllWorkItems/, rel);
  }
});

test("file SQL: chỉ chèn (ON CONFLICT DO NOTHING), cấp đúng quyền cho vai trò ceo, chạy tự động được", () => {
  const sql = read("prisma/sql/2026-12-11-ogs141-view-all-work.sql");
  const code = sql.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(code, /\b(DELETE|UPDATE|DROP|TRUNCATE|ALTER|BEGIN|COMMIT)\b/i);
  assert.doesNotMatch(sql, /^\\/m);
  const inserts = code.match(/INSERT INTO/g) ?? [];
  assert.equal(inserts.length, 2);
  assert.equal((code.match(/ON CONFLICT DO NOTHING;/g) ?? []).length, 2);
  assert.match(code, /\('ceo', 'work_items\.view_all'\)/);
  const perm = PERMISSIONS.find((p) => p.key === PERM)!;
  assert.ok(code.includes(`('work_items.view_all', '${perm.module}', '${perm.label}')`), "dòng permission phải khớp catalog");
});
