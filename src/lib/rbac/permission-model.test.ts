import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPermission, permissionKeysOf, type UserGrants } from "./permission-model";
import { DEFAULT_ROLE_GRANTS, SYSTEM_ROLES } from "./catalog";

const grants = (g: Partial<UserGrants>): UserGrants => ({ isAdmin: false, isSystem: false, keys: new Set(), ...g });

test("hasPermission: admin có mọi quyền thường nhưng KHÔNG có quyền lương", () => {
  const admin = grants({ isAdmin: true });
  assert.equal(hasPermission(admin, "hr.manage"), true);
  assert.equal(hasPermission(admin, "roles.manage"), true);
  assert.equal(hasPermission(admin, "hr.salary"), false);
  assert.equal(permissionKeysOf(admin).includes("hr.salary"), false);
  assert.equal(permissionKeysOf(admin).includes("hr.manage"), true);
});

test("hasPermission: admin được gán thêm role mang hr.salary thì có", () => {
  const admin = grants({ isAdmin: true, keys: new Set(["hr.salary"]) });
  assert.equal(hasPermission(admin, "hr.salary"), true);
});

test("hasPermission: HR Admin (hr.manage) không có lương; role HR / CEO có", () => {
  assert.equal(hasPermission(grants({ keys: new Set(DEFAULT_ROLE_GRANTS.hr_admin) }), "hr.salary"), false);
  assert.equal(hasPermission(grants({ keys: new Set(DEFAULT_ROLE_GRANTS.hr) }), "hr.salary"), true);
  assert.equal(hasPermission(grants({ keys: new Set(DEFAULT_ROLE_GRANTS.ceo) }), "hr.salary"), true);
  assert.equal(hasPermission(grants({ keys: new Set(DEFAULT_ROLE_GRANTS.dev) }), "hr.salary"), false);
});

test("hasPermission: tài khoản hệ thống (bot) không bao giờ có quyền lương", () => {
  assert.equal(hasPermission(grants({ isSystem: true, keys: new Set(["hr.salary"]) }), "hr.salary"), false);
  assert.equal(hasPermission(grants({ isSystem: true, keys: new Set(["goals.view"]) }), "goals.view"), true);
});

test("catalog: chỉ role HR / CEO (cũ + V6.3 v63_ceo — OGS-168) mặc định mang hr.salary, role admin không phải nguồn quyền lương", () => {
  const withSalary = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, keys]) => keys.includes("hr.salary"))
    .map(([key]) => key)
    .sort();
  assert.deepEqual(withSalary, ["ceo", "hr", "v63_ceo"]);
  const names = SYSTEM_ROLES.filter((r) => r.key === "hr" || r.key === "ceo").map((r) => [r.name, r.isAdmin]);
  assert.deepEqual(names, [
    ["HR", false],
    ["CEO", false],
  ]);
});

test("Data Hub (OGS-83): quyền sửa Agent Control / KPI / xem công thức chỉ CEO (+ Admin qua bypass), không cho Kế toán", () => {
  const keys = ["datahub.agent.manage", "datahub.kpi.manage", "datahub.formula.view"] as const;
  const holders = (k: string) =>
    Object.entries(DEFAULT_ROLE_GRANTS)
      .filter(([, ks]) => (ks as readonly string[]).includes(k))
      .map(([role]) => role);
  for (const k of keys) {
    assert.deepEqual(holders(k), ["ceo"], k);
    assert.equal(hasPermission(grants({ isAdmin: true }), k), true, k);
    assert.equal(hasPermission(grants({ keys: new Set(DEFAULT_ROLE_GRANTS.accountant) }), k), false, k);
    assert.equal(hasPermission(grants({ keys: new Set(DEFAULT_ROLE_GRANTS.dev) }), k), false, k);
  }
});
