import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isCatalogPermission, isV63RoleKey, normalizeTeamName, parseV63Role, v63RoleKey, v63RoleSyncPlan } from "./v63-model";

test("parseV63Role: 5 mã cố định, còn lại null (người dùng cũ)", () => {
  for (const r of ["ceo", "mgr", "staff", "fin", "ppl"]) assert.equal(parseV63Role(r), r);
  for (const r of [null, undefined, "", "CEO", "admin", "v63_ceo", 1]) assert.equal(parseV63Role(r), null);
  assert.equal(v63RoleKey("fin"), "v63_fin");
  assert.ok(isV63RoleKey("v63_ppl"));
  assert.ok(!isV63RoleKey("ceo") && !isV63RoleKey("v63_x") && !isV63RoleKey("finance"));
});

test("đồng bộ gán vai trò: chỉ giữ đúng 1 role v63_*, không đụng role cũ", () => {
  assert.deepEqual(v63RoleSyncPlan(["dev", "ceo"], "mgr"), { remove: [], add: ["v63_mgr"] });
  assert.deepEqual(v63RoleSyncPlan(["dev", "v63_staff"], "mgr"), { remove: ["v63_staff"], add: ["v63_mgr"] });
  assert.deepEqual(v63RoleSyncPlan(["v63_mgr", "v63_fin", "hr"], "mgr"), { remove: ["v63_fin"], add: [] });
  assert.deepEqual(v63RoleSyncPlan(["v63_mgr", "admin"], null), { remove: ["v63_mgr"], add: [] });
  assert.deepEqual(v63RoleSyncPlan(["qa"], null), { remove: [], add: [] });
});

test("tên team + khoá quyền riêng", () => {
  assert.equal(normalizeTeamName("  Team   A "), "Team A");
  assert.equal(normalizeTeamName("   "), null);
  assert.equal(normalizeTeamName("x".repeat(121)), null);
  assert.equal(normalizeTeamName(5), null);
  assert.ok(isCatalogPermission("finance.view", ["finance.view"]));
  assert.ok(!isCatalogPermission("finance.delete_all", ["finance.view"]));
});

test("AC9: hàm đổi vai trò / team / quyền riêng / team đều ghi audit_log kèm before / after và người làm", () => {
  const src = readFileSync(join(process.cwd(), "src/lib/rbac/v63-admin.ts"), "utf8");
  for (const fn of ["setV63Roles", "setTeam", "grantPermission", "revokePermission", "createTeam", "archiveTeam"]) {
    const body = src.slice(src.indexOf(`export async function ${fn}(`));
    const end = body.indexOf("\nexport async function ", 10);
    const text = end > 0 ? body.slice(0, end) : body;
    assert.match(text, /await audit\(tx, \{/, fn);
    assert.match(text, /actorId: input\.actorId/, fn);
    assert.match(text, /before:/, fn);
    assert.match(text, /after:/, fn);
    // Ghi nhật ký trong CÙNG transaction với thay đổi.
    assert.match(text, /db\.\$transaction\(async \(tx\)/, fn);
  }
  // Thu hồi = revoked_at, không xoá dòng.
  assert.doesNotMatch(src, /userPermission\.delete/);
});
