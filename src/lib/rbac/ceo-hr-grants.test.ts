// node:test — chạy: npx tsx --test src/lib/rbac/ceo-hr-grants.test.ts
// OGS-87: vai trò CEO xem tất cả (mọi *.view + roles.manage), vai trò HR xem 05 Finance + tab Phân quyền (chỉ xem), nhân viên thường
// không thấy 03 / 05 / lương. Tab Phân quyền ở 06 (/hr/roles) dùng lại màn Vai trò; action sửa vai trò / quyền chặn ở máy chủ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, PERMISSIONS, V63_PERMISSION_KEYS, type PermissionKey } from "./catalog";
import { hasPermission, type UserGrants } from "./permission-model";
import { visibleAppNav } from "@/lib/app-shell/app-nav-model";

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

const SQL_FILE = "prisma/sql/2026-12-10-ogs87-ceo-hr-perms.sql";
// OGS-166: khoá của bảng quyền V6.3 chỉ cấp cho 5 vai trò v63_* — vai trò CEO cũ không đổi (AC7), nên không tính ở đây.
const VIEW_KEYS = PERMISSIONS.map((p) => p.key).filter((k) => k.endsWith(".view") && !V63_PERMISSION_KEYS.includes(k));
const STAFF_ROLES = ["qa", "dev", "sale", "operation"] as const;
/**
 * *.view thêm sau OGS-87 — CEO được cấp ở DB bằng prisma/sql/2026-12-11-ogs146-projects-datahub-view.sql (OGS-146) và
 * prisma/sql/2026-12-23-ogs202-expense-due-date-recon-perm.sql (OGS-202: finance.recon.view).
 */
const LATER_VIEW_KEYS = ["projects.view", "datahub.view", "hr.view", "finance.recon.view"] as const;

const userWith = (roleKey: string): UserGrants => ({ isAdmin: false, isSystem: false, keys: new Set(DEFAULT_ROLE_GRANTS[roleKey]) });
const can = (roleKey: string, perm: PermissionKey) => hasPermission(userWith(roleKey), perm);
/** Mục menu 01–09 người giữ vai trò thấy (cùng luật cổng như layout: view hoặc manage). */
const navKeys = (roleKey: string) =>
  visibleAppNav({
    ceoView: can(roleKey, "ceo.view"),
    financeView: can(roleKey, "finance.view") || can(roleKey, "finance.manage"),
    commerceView: can(roleKey, "commerce.view") || can(roleKey, "commerce.manage"),
    companyHubView: can(roleKey, "companyHub.view") || can(roleKey, "companyHub.manage"),
    projectsView: can(roleKey, "projects.view"),
    dataHubView: can(roleKey, "datahub.view"),
    hrView: can(roleKey, "hr.view") || can(roleKey, "hr.manage"),
  }).map((i) => i.key);

test("CEO (không phải Admin): có MỌI quyền *.view trong catalog + roles.manage + lương; thấy 03 và 05", () => {
  for (const k of VIEW_KEYS) assert.equal(can("ceo", k), true, k);
  assert.equal(can("ceo", "roles.manage"), true);
  assert.equal(can("ceo", "hr.salary"), true);
  const nav = navKeys("ceo");
  assert.ok(nav.includes("ceo") && nav.includes("finance"), nav.join(","));
});

test("CEO: không thêm quyền sửa nào ngoài roles.manage (giữ nguyên quyền sửa đã có trước OGS-87) + quản lý tài khoản OGS-168", () => {
  const manageBefore = [
    "hr.manage",
    "commerce.manage",
    "datahub.agent.manage",
    "datahub.kpi.manage",
    "companyHub.manage",
  ];
  // OGS-141: work_items.view_all là quyền XEM (Tất cả việc, chỉ đọc) — không tính là quyền sửa.
  // OGS-168: CEO thêm / sửa / đổi vai trò / khóa tài khoản, xử lý hàng chờ phân công lại, cấp quyền xem lương.
  const accounts = ["users.create", "users.edit", "users.role", "users.reassign", "users.salary_grant"];
  // OGS-252: Xoá tài liệu Company Hub (chỉ CEO và People).
  const hubDelete = ["companyHub.delete"];
  // OGS-395: Nhập từ Sheet / Xuất Excel FO ở tab Giao dịch NH + Đối soát (chỉ CEO và Finance) — không phải quyền sửa Finance chung.
  const bankSheet = ["finance.bank.sheet"];
  const nonView = DEFAULT_ROLE_GRANTS.ceo.filter((k) => !k.endsWith(".view") && k !== "hr.salary" && k !== "work_items.view_all").sort();
  assert.deepEqual(nonView, [...manageBefore, "roles.manage", ...accounts, ...hubDelete, ...bankSheet].sort());
  for (const k of ["finance.manage", "users.delete", "notifications.send", "products.edit"] as const) {
    assert.equal(can("ceo", k), false, k);
  }
});

test("HR: KHÔNG còn xem 05 Finance (OGS-201 thu lại), xem tab Phân quyền (không sửa, không users.view), thấy lương", () => {
  assert.equal(can("hr", "finance.view"), false);
  assert.equal(can("hr", "finance.manage"), false);
  assert.equal(can("hr", "roles.view"), true);
  assert.equal(can("hr", "roles.manage"), false);
  assert.equal(can("hr", "users.view"), false);
  assert.equal(can("hr", "hr.salary"), true);
  assert.equal(can("hr", "ceo.view"), false);
  assert.equal(navKeys("hr").includes("finance"), false);
  assert.equal(navKeys("hr").includes("ceo"), false);
});

test("HR Admin không đổi (OGS-87 không đụng; OGS-168: People là vai trò V6.3 v63_ppl, không phải HR Admin)", () => {
  assert.deepEqual(DEFAULT_ROLE_GRANTS.hr_admin, ["hr.manage", "companyHub.view"]);
  assert.equal(can("hr_admin", "hr.salary"), false);
  assert.equal(can("hr_admin", "users.salary_grant"), false);
});

test("nhân viên thường: không có 03, 05, lương, không xem / sửa phân quyền", () => {
  for (const role of STAFF_ROLES) {
    for (const k of ["ceo.view", "finance.view", "finance.manage", "hr.salary", "roles.view", "roles.manage"] as const) {
      assert.equal(can(role, k), false, `${role} ${k}`);
    }
    const nav = navKeys(role);
    assert.equal(nav.includes("ceo") || nav.includes("finance"), false, `${role}: ${nav.join(",")}`);
  }
});

test("file SQL OGS-87: chỉ chèn (ON CONFLICT DO NOTHING), không xoá / sửa, cấp đúng phần quyền thêm của CEO / HR trong catalog", () => {
  const sql = read(SQL_FILE);
  const code = sql.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(code, /\b(DELETE|UPDATE|DROP|TRUNCATE|ALTER)\b/i);
  const inserts = code.match(/INSERT INTO/g) ?? [];
  const conflicts = code.match(/ON CONFLICT DO NOTHING;/g) ?? [];
  assert.equal(inserts.length, 2);
  assert.equal(conflicts.length, inserts.length);
  assert.doesNotMatch(code, /'hr_admin'/);

  const pairs = [...code.matchAll(/\('(ceo|hr)', '([\w.]+)'\)/g)].map((m) => [m[1], m[2]] as const);
  const of = (role: string) => pairs.filter(([r]) => r === role).map(([, k]) => k).sort();
  // CEO: đủ mọi *.view trong catalog + roles.manage; HR: đúng finance.view + roles.view.
  // Quyền *.view thêm SAU OGS-87 được cấp bằng file SQL riêng của việc đó (file đã chạy thì không sửa).
  const later = new Set<string>(LATER_VIEW_KEYS);
  assert.deepEqual(of("ceo"), [...VIEW_KEYS.filter((k) => !later.has(k)), "roles.manage"].sort());
  assert.deepEqual(of("hr"), ["finance.view", "roles.view"]);
  // OGS-201 (Anna 21/12): HR cũ bị thu finance.view — DB đang chạy thu bằng prisma/sql/2026-12-21-ogs201-hr-finance-view.sql.
  const revokedLater = new Set(["hr finance.view"]);
  for (const [role, key] of pairs) {
    if (revokedLater.has(`${role} ${key}`)) continue;
    assert.ok((DEFAULT_ROLE_GRANTS[role] as readonly string[]).includes(key), `${role} ${key} phải có trong catalog`);
  }
  // Quyền nào được cấp cũng có dòng tạo sẵn trong bảng permission (DB chưa khởi động bản mới vẫn chạy được).
  const permRows = new Set([...code.matchAll(/\('([\w.]+)', '\w+', '[^']*'\)/g)].map((m) => m[1]));
  for (const [, key] of pairs) assert.ok(permRows.has(key), key);
});

test("action sửa vai trò / quyền kiểm roles.manage ở máy chủ trước khi làm gì (HR chỉ roles.view gọi thẳng bị từ chối)", () => {
  const src = read("src/actions/roles.ts");
  assert.match(src, /^"use server";/);
  const fns = new Map([...src.matchAll(/export async function (\w+)\([^)]*\)[^\n]*\{\n\s*([^\n]+)/g)].map((m) => [m[1], m[2]]));
  for (const name of ["createRole", "setRolePermission", "assignUserRoles"]) {
    assert.match(fns.get(name) ?? "", /requirePermission\("roles\.manage"\)/, `${name} phải kiểm roles.manage ở dòng đầu`);
  }
  // OGS-127: đổi tên / màu / mô tả và xoá role CHỈ Admin hệ thống (CEO có roles.manage vẫn bị từ chối).
  for (const name of ["updateRole", "deleteRole"]) {
    assert.match(fns.get(name) ?? "", /await requireRoleAdmin\(\)/, `${name} phải kiểm Admin hệ thống ở dòng đầu`);
  }
  assert.match(src, /async function requireRoleAdmin\(\) \{\n\s*const session = await requireAuth\(\);\n\s*if \(!\(await isAdminUser\(session\.user\.id\)\)\) throw new ActionError\(ADMIN_ONLY_ROLE_INFO\);/);
  assert.match(fns.get("getRolesWithMatrix") ?? "", /requirePermission\("roles\.view"\)/);
  assert.match(fns.get("getUsersWithRoles") ?? "", /requirePermission\("users\.view"\)/);
});

test("tab Phân quyền (/hr/roles) và lối /roles cũ dùng chung bộ nạp: cần roles.view, sửa theo roles.manage, danh sách người theo users.view", () => {
  const loader = read("src/lib/rbac/roles-page-data.ts");
  assert.match(loader, /if \(!perms\.includes\("roles\.view"\)\) return null;/);
  assert.match(loader, /canManage: perms\.includes\("roles\.manage"\)/);
  assert.match(loader, /const canViewUsers = perms\.includes\("users\.view"\)/);
  assert.match(loader, /canViewUsers \? getUsersWithRoles\(\) : Promise\.resolve\(\[\]\)/);

  for (const [rel, fallback] of [
    ["src/app/(dashboard)/hr/roles/page.tsx", "/hr/employees"],
    ["src/app/(dashboard)/roles/page.tsx", "/calendar"],
  ] as const) {
    const src = read(rel);
    const load = src.indexOf("await loadRolesPageData(");
    const deny = src.indexOf(`if (!data) redirect("${fallback}")`);
    const render = src.indexOf("<RolesManager {...data} />");
    assert.ok(load > 0 && deny > load && render > deny, `${rel}: kiểm quyền trước khi hiện màn Vai trò`);
  }
  // Màn Vai trò: không roles.manage → ma trận chỉ xem, ẩn "Role mới" / "Lưu thay đổi".
  const manager = read("src/components/roles/roles-manager.tsx");
  assert.match(manager, /readOnly=\{!canManage\}/);
  assert.match(manager, /\{canManage && \(\s*<button[^>]*onClick=\{\(\) => setCreating\(true\)\}/);
  assert.match(manager, /\{canManage && <UnsavedBar/);
});

test("HrNav: mục Phân quyền chỉ hiện khi có roles.view; mọi trang 06 truyền cờ (OGS-204: 5 tab People)", () => {
  // Luật tab ở people-nav-model.ts (test: src/lib/hr/people-nav-model.test.ts); HrNav chỉ vẽ theo hrNavTabs.
  const nav = read("src/components/hr/hr-ui.tsx");
  assert.match(nav, /const tabs = hrNavTabs\(access\)/);
  assert.match(read("src/lib/hr/people-nav-model.ts"), /access\.canViewRoles \? \[\{ key: "roles" as const, href: HR_HREF\.roles \}\] : \[\]/);
  const vi = JSON.parse(read("messages/vi.json")) as { components: { hr: { hrUi: { sub: Record<string, string> } } } };
  // OGS-421: mục con đổi tên "Quyền theo vai trò" (4 mục con: Người dùng · Tài khoản hệ thống · Quyền theo vai trò · Hàng chờ phân công lại).
  assert.equal(vi.components.hr.hrUi.sub.roles, "Quyền theo vai trò");
  assert.match(read("src/lib/hr/access.ts"), /canViewRoles: hasPermission\(grants, "roles\.view"\)/);
  for (const rel of ["employees", "org", "catalog", "roles", "reassign", "accounts", "salary", "attendance", "files"]) {
    const src = read(`src/app/(dashboard)/hr/${rel}/page.tsx`);
    assert.match(src, /loadHrNavAccess\(session, viewer\)/, rel);
    assert.match(src, /<HrNav access=\{nav\} \/>/, rel);
  }
});
