// node:test — chạy: npx tsx --test src/lib/rbac/ceo-only-grant.test.ts
// OGS-168 (Anna 19/12): chỉ CEO được gán / gỡ vai trò CEO (cũ hoặc V6.3), bật / tắt quyền xem lương (hr.salary) và quyền cấp lương
// (users.salary_grant). Admin và người có quyền sửa bảng phân quyền (roles.manage) KHÔNG tự trao các thứ này, kể cả cho chính mình /
// vai trò của chính mình. Luật thuần + máy chủ gọi đúng luật + API 403.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS } from "./catalog";
import { hasPermission, type UserGrants } from "./permission-model";
import {
  CEO_ONLY_GRANT,
  CEO_ONLY_PERMISSION,
  CEO_ROLE_KEYS,
  ceoOnlyAssignBlock,
  ceoOnlyPermissionBlock,
  ceoOnlyV63RoleBlock,
  isCeoOnlyRole,
  keepCeoOnlyPermission,
} from "./role-admin-model";
import { apiStatusOf } from "@/lib/users/users-api-model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const CEO_ROLE = { key: "ceo", permKeys: [] as string[] };
const V63_CEO_ROLE = { key: "v63_ceo", permKeys: [] as string[] };
const GRANT_ROLE = { key: "custom_grant", permKeys: [CEO_ONLY_PERMISSION] };
const SALARY_ROLE = { key: "hr", permKeys: ["users.view", "hr.salary"] };
const NORMAL_ROLE = { key: "qa", permKeys: ["users.view", "hr.manage"] };

/** "CEO" ở luật này = người giữ users.salary_grant (máy chủ: can(actor, "users.salary_grant")). */
const isCeo = (g: UserGrants) => hasPermission(g, CEO_ONLY_PERMISSION);
const grants = (keys: readonly string[], isAdmin = false): UserGrants => ({ isAdmin, isSystem: false, keys: new Set(keys) });

test("ai được coi là CEO: vai trò CEO cũ và V6.3 có; Admin, People, HR Admin, người có roles.manage, bot không có", () => {
  assert.ok(EXPLICIT_ONLY_PERMISSIONS.has(CEO_ONLY_PERMISSION), "quyền chỉ gán — Admin không tự có");
  // OGS-226 (bỏ vai cũ): luật theo tên vai (CEO cuối cùng, người đổi vai) chỉ nhận CEO V6.3.
  assert.deepEqual(CEO_ROLE_KEYS, ["v63_ceo"]);
  assert.equal(isCeo(grants(DEFAULT_ROLE_GRANTS.ceo)), true);
  assert.equal(isCeo(grants(DEFAULT_ROLE_GRANTS.v63_ceo)), true);
  assert.equal(isCeo(grants([], true)), false, "Admin hệ thống");
  assert.equal(isCeo(grants(DEFAULT_ROLE_GRANTS.v63_ppl)), false, "People (v63_ppl)");
  assert.equal(isCeo(grants(DEFAULT_ROLE_GRANTS.hr_admin)), false, "HR Admin");
  assert.equal(isCeo(grants(["roles.view", "roles.manage", "users.view"])), false, "người sửa được bảng phân quyền");
  assert.equal(isCeo({ isAdmin: true, isSystem: true, keys: new Set([CEO_ONLY_PERMISSION]) }), false, "bot");
});

test("isCeoOnlyRole: vai trò CEO (cũ / V6.3) hoặc vai trò mang quyền xem lương / cấp lương; vai trò thường thì không", () => {
  assert.equal(isCeoOnlyRole(CEO_ROLE), true);
  assert.equal(isCeoOnlyRole(V63_CEO_ROLE), true);
  assert.equal(isCeoOnlyRole(GRANT_ROLE), true);
  assert.equal(isCeoOnlyRole(SALARY_ROLE), true, "gán vai trò có xem lương = cấp quyền xem lương");
  assert.equal(isCeoOnlyRole(NORMAL_ROLE), false);
});

test("gán vai trò CEO: Admin / người có roles.manage bị chặn (kể cả cho chính mình) → 403; CEO được", () => {
  const admin = isCeo(grants([], true));
  const roleManager = isCeo(grants(["roles.manage"]));
  assert.equal(ceoOnlyAssignBlock(admin, [CEO_ROLE]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyAssignBlock(roleManager, [CEO_ROLE]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyAssignBlock(isCeo(grants(DEFAULT_ROLE_GRANTS.ceo)), [CEO_ROLE]), null);
  assert.equal(apiStatusOf(CEO_ONLY_GRANT), 403);
});

test("gán vai trò có quyền cấp lương: không phải CEO bị chặn; gỡ cũng bị chặn; vai trò thường vẫn gán được", () => {
  assert.equal(ceoOnlyAssignBlock(false, [GRANT_ROLE]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyAssignBlock(false, [SALARY_ROLE]), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyAssignBlock(false, [NORMAL_ROLE, GRANT_ROLE]), CEO_ONLY_GRANT, "lẫn trong nhiều vai trò");
  assert.equal(ceoOnlyAssignBlock(false, [NORMAL_ROLE]), null);
  assert.equal(ceoOnlyAssignBlock(false, []), null);
  assert.equal(ceoOnlyAssignBlock(true, [GRANT_ROLE, CEO_ROLE]), null);
});

test("bảng phân quyền: bật / tắt ô xem lương, ô cấp lương — chỉ CEO (kể cả vai trò của chính người sửa); ô khác không ảnh hưởng", () => {
  assert.equal(ceoOnlyPermissionBlock(false, CEO_ONLY_PERMISSION), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyPermissionBlock(true, CEO_ONLY_PERMISSION), null);
  assert.equal(ceoOnlyPermissionBlock(false, "hr.salary"), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyPermissionBlock(true, "hr.salary"), null);
  assert.equal(ceoOnlyPermissionBlock(false, "users.view"), null);
  assert.equal(ceoOnlyPermissionBlock(false, "roles.manage"), null);
});

test("vai trò V6.3: đặt thành CEO hoặc gỡ CEO — chỉ CEO; đổi giữa vai trò khác thì không chặn", () => {
  assert.equal(ceoOnlyV63RoleBlock(false, null, "ceo"), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, "ceo", "ppl"), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, "ceo", null), CEO_ONLY_GRANT);
  assert.equal(ceoOnlyV63RoleBlock(false, "mgr", "ppl"), null);
  assert.equal(ceoOnlyV63RoleBlock(false, "ceo", "ceo"), null);
  assert.equal(ceoOnlyV63RoleBlock(true, null, "ceo"), null);
});

test("keepCeoOnlyPermission: không phải CEO thì ô xem lương / cấp lương giữ như đã lưu; CEO đổi tự do", () => {
  assert.deepEqual(keepCeoOnlyPermission(["a", CEO_ONLY_PERMISSION], ["a"], false), ["a"]);
  assert.deepEqual(keepCeoOnlyPermission(["a", "hr.salary"], ["a"], false), ["a"]);
  assert.deepEqual(keepCeoOnlyPermission(["a"], ["a", "hr.salary"], false), ["a", "hr.salary"]);
  assert.deepEqual(keepCeoOnlyPermission(["a"], ["a", CEO_ONLY_PERMISSION], false), ["a", CEO_ONLY_PERMISSION]);
  assert.deepEqual(keepCeoOnlyPermission(["a", "b"], ["a"], false), ["a", "b"]);
  assert.deepEqual(keepCeoOnlyPermission(["a", CEO_ONLY_PERMISSION], ["a"], true), ["a", CEO_ONLY_PERMISSION]);
  assert.deepEqual(keepCeoOnlyPermission(["a"], ["a", CEO_ONLY_PERMISSION], true), ["a"]);
});

test("máy chủ: assignUserRoles và setRolePermission gọi luật chỉ-CEO trước khi ghi", () => {
  const src = read("src/actions/roles.ts");
  const body = (name: string) => {
    const start = src.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, name);
    return src.slice(start, src.indexOf("\n}\n", start));
  };
  assert.match(src, /const isCeoActor = \(userId: string\) => can\(userId, CEO_ONLY_PERMISSION\);/);

  const assign = body("assignUserRoles");
  const assignGuard = assign.indexOf("ceoOnlyAssignBlock(await isCeoActor(session.user.id), changed)");
  assert.ok(assignGuard > 0, "assignUserRoles kiểm chỉ-CEO");
  assert.ok(assignGuard < assign.indexOf("userRoleAssignment.createMany"), "kiểm trước khi gán");
  assert.ok(assignGuard < assign.indexOf("userRoleAssignment.deleteMany"), "kiểm trước khi gỡ");
  assert.match(assign, /\[\.\.\.added, \.\.\.toRemove\.map\(\(a\) => a\.role\)\]/, "cả vai trò thêm lẫn vai trò gỡ");

  const perm = body("setRolePermission");
  const permGuard = perm.indexOf("ceoOnlyPermissionBlock(await isCeoActor(session.user.id), key)");
  assert.ok(permGuard > 0, "setRolePermission kiểm chỉ-CEO");
  assert.ok(permGuard < perm.indexOf("rolePermission.upsert"), "kiểm trước khi bật");
  assert.ok(permGuard < perm.indexOf("rolePermission.deleteMany"), "kiểm trước khi tắt");
  assert.match(perm, /CEO_ONLY_PERMISSIONS\.includes\(key\)/, "cả ô xem lương lẫn ô cấp lương");
});

test("máy chủ: vai trò V6.3 và quyền riêng (OGS-166) cũng đi qua luật chỉ-CEO", () => {
  const src = read("src/actions/v63-access.ts");
  const body = (name: string) => {
    const start = src.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, name);
    return src.slice(start, src.indexOf("\n}\n", start));
  };
  assert.match(src, /const isCeoActor = \(userId: string\) => can\(userId, CEO_ONLY_PERMISSION\);/);
  // OGS-329: lưu danh sách vai (setUserV63Roles); hàm 1 vai đi đúng đường đó.
  const role = body("setUserV63Roles");
  assert.ok(role.indexOf("assertCeoV63Change(") > 0 && role.indexOf("assertCeoV63Change(") < role.indexOf("core.setV63Roles("), "đổi vai trò V6.3 kiểm trước");
  assert.match(body("setUserV63Role"), /return setUserV63Roles\(userId, role === null \? \[\] : \[role\]\);/);
  for (const name of ["grantUserPermission", "revokeUserPermission"]) {
    const b = body(name);
    assert.ok(b.indexOf("assertCeoOnlyPermission(") > 0 && b.indexOf("assertCeoOnlyPermission(") < b.indexOf("core."), name);
  }
});

test("câu lỗi có bản dịch (server-error-sources + messages vi / en)", () => {
  assert.match(read("src/i18n/server-error-sources.ts"), new RegExp(`chiCeoGanVaiTroCeo: "${CEO_ONLY_GRANT}"`));
  const vi = JSON.parse(read("messages/vi.json")) as { serverErrors: Record<string, string> };
  const en = JSON.parse(read("messages/en.json")) as { serverErrors: Record<string, string> };
  assert.equal(vi.serverErrors.chiCeoGanVaiTroCeo, CEO_ONLY_GRANT);
  assert.ok(en.serverErrors.chiCeoGanVaiTroCeo);
});
