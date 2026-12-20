import { test } from "node:test";
import assert from "node:assert/strict";
import { PERMISSION_MODULES } from "./catalog";
import { v63RoleMatrix } from "./v63-role-matrix-model";

// OGS-183: bảng "Quyền theo vai trò" (tab của trang Hệ thống) đọc V63_ROLE_GRANTS.

test("hàng = 5 vai trò V6.3 theo thứ tự ceo · mgr · staff · fin · ppl", () => {
  assert.deepEqual(v63RoleMatrix().roles, ["ceo", "mgr", "staff", "fin", "ppl"]);
});

test("cột = module có quyền được cấp, theo thứ tự PERMISSION_MODULES; không có module thừa", () => {
  const { modules } = v63RoleMatrix();
  const order = PERMISSION_MODULES.map((m) => m.key);
  assert.deepEqual([...modules].sort((a, b) => order.indexOf(a) - order.indexOf(b)), modules);
  for (const m of ["ceo", "clients", "finance", "people", "datahub", "companyHub", "commercialOps", "roles"]) assert.ok(modules.includes(m), m);
  for (const m of ["goals", "quality", "commerce", "chat"]) assert.ok(!modules.includes(m), m);
});

test("ô ✓ / – theo quyền của từng vai trò", () => {
  const { cells } = v63RoleMatrix();
  // Hệ thống (Data Hub) và Quyền theo vai trò (module roles — modulemap.view) chỉ CEO.
  assert.deepEqual([cells.ceo.datahub, cells.mgr.datahub, cells.staff.datahub, cells.fin.datahub, cells.ppl.datahub], [true, false, false, false, false]);
  assert.deepEqual([cells.ceo.roles, cells.mgr.roles, cells.staff.roles, cells.fin.roles, cells.ppl.roles], [true, false, false, false, false]);
  assert.deepEqual([cells.ceo.finance, cells.mgr.finance, cells.staff.finance, cells.fin.finance, cells.ppl.finance], [true, true, true, true, false]);
  assert.deepEqual([cells.ceo.people, cells.mgr.people, cells.staff.people, cells.fin.people, cells.ppl.people], [true, false, false, false, true]);
  assert.equal(cells.mgr.approvals, true);
  assert.equal(cells.staff.approvals, false);
  // Company Hub: mọi vai trò.
  for (const role of ["ceo", "mgr", "staff", "fin", "ppl"] as const) assert.equal(cells[role].companyHub, true, role);
});

test("bảng quyền khác (tham số) → ô theo đúng bảng đó", () => {
  const m = v63RoleMatrix({ v63_ceo: ["ceo.overview"], v63_mgr: [], v63_staff: [], v63_fin: ["finance.view"], v63_ppl: [] });
  assert.deepEqual(m.modules, ["ceo", "finance"]);
  assert.equal(m.cells.ceo.finance, false);
  assert.equal(m.cells.fin.finance, true);
});
