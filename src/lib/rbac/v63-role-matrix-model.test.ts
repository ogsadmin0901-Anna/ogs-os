import { test } from "node:test";
import assert from "node:assert/strict";
import { V63_MATRIX_COLUMNS, v63GrantMapOf, v63RoleMatrix } from "./v63-role-matrix-model";

// OGS-183 / OGS-186: bảng "Quyền theo vai trò" (tab của trang Hệ thống) — 5 vai × đúng 8 cột, ô ✓ theo khoá vào phân hệ.

// OGS-226: + hàng vai gộp Tài chính & Nhân sự (finppl) cuối bảng. OGS-272: bỏ hàng Kinh doanh & Vận hành (salesops).
const ROLES = ["ceo", "mgr", "staff", "fin", "ppl", "finppl"] as const;
const col = (m: ReturnType<typeof v63RoleMatrix>, key: (typeof V63_MATRIX_COLUMNS)[number]["key"]) => ROLES.map((r) => m.cells[r][key]);

test("hàng = 5 vai trò V6.3 + vai gộp theo thứ tự ceo · mgr · staff · fin · ppl · finppl (OGS-272: không còn salesops)", () => {
  assert.deepEqual(v63RoleMatrix().roles, ROLES);
  assert.ok(!(v63RoleMatrix().roles as readonly string[]).includes("salesops"));
});

test("AC1: đúng 8 cột theo thứ tự Anna chốt; không còn cột Nhân sự, Commercial Operations, Data Hub riêng…", () => {
  const { modules } = v63RoleMatrix();
  assert.deepEqual(modules, ["workItems", "ceo", "finance", "datahub", "companyHub", "clients", "people", "approvals"]);
  for (const m of ["hr", "commercialOps", "roles", "projects", "goals"]) assert.ok(!(modules as readonly string[]).includes(m), m);
});

test("AC1 / AC5: ô ✓ / – đúng bảng Anna chốt 20/12 (bảng quyền mặc định)", () => {
  const m = v63RoleMatrix();
  //                                         ceo   mgr    staff  fin    ppl    finppl
  assert.deepEqual(col(m, "workItems"), [true, false, false, false, false, false]);
  assert.deepEqual(col(m, "ceo"), [true, false, false, false, false, false]);
  assert.deepEqual(col(m, "finance"), [true, false, false, true, false, true]);
  assert.deepEqual(col(m, "datahub"), [true, false, false, false, false, false]);
  assert.deepEqual(col(m, "companyHub"), [true, true, true, true, true, true]);
  assert.deepEqual(col(m, "clients"), [true, true, true, true, false, true]);
  assert.deepEqual(col(m, "people"), [true, false, false, false, true, true]);
  assert.deepEqual(col(m, "approvals"), [true, true, false, false, false, false]);
});

test("ô ✓ theo khoá vào phân hệ, không theo nhóm: Giá trị HĐ / Đã thu không làm hiện ✓ Tài chính", () => {
  const m = v63RoleMatrix({ v63_ceo: [], v63_mgr: ["contract.value.view", "money.collected.view"], v63_staff: ["finance.view"], v63_fin: ["finance.manage"], v63_ppl: ["hr.manage"] });
  assert.deepEqual(col(m, "finance"), [false, false, true, true, false, false]);
  // Quyền con của Nhân sự (hr.manage) không làm hiện ✓ People — cần people.view.
  assert.equal(m.cells.ppl.people, false);
  // Khoá không thuộc 8 cột (commercial_ops.view, modulemap.view…) không tạo cột mới.
  const n = v63RoleMatrix({ v63_ceo: ["commercial_ops.view", "modulemap.view", "projects.view"], v63_mgr: [], v63_staff: [], v63_fin: [], v63_ppl: [] });
  assert.equal(n.modules.length, 8);
  assert.ok(Object.values(n.cells.ceo).every((v) => !v));
});

test("Duyệt việc: duyệt để trình (Manager) hoặc duyệt cuối (CEO) đều ✓", () => {
  const m = v63RoleMatrix({ v63_ceo: ["task.approve_final"], v63_mgr: ["task.approve_submit"], v63_staff: [], v63_fin: [], v63_ppl: [] });
  assert.deepEqual(col(m, "approvals"), [true, true, false, false, false, false]);
});

test("gom dòng role_permission trong DB: chỉ 5 vai v63_*, vai chưa có dòng nào → không quyền", () => {
  const map = v63GrantMapOf([
    { roleKey: "v63_fin", permissionKey: "finance.view" },
    { roleKey: "v63_fin", permissionKey: "clients.view" },
    { roleKey: "ceo", permissionKey: "finance.view" },
    { roleKey: "v63_ppl", permissionKey: "people.view" },
  ]);
  assert.deepEqual(map.v63_fin, ["finance.view", "clients.view"]);
  assert.deepEqual(map.v63_ceo, []);
  assert.ok(!("ceo" in map));
  const m = v63RoleMatrix(map);
  assert.deepEqual(col(m, "finance"), [false, false, false, true, false, false]);
  assert.equal(m.cells.ppl.people, true);
  // Vai gộp chưa tạo trong DB (file SQL chạy tay chưa chạy) → hàng trống, không lỗi.
  assert.deepEqual(map.v63_finppl, []);
  // OGS-272: role v63_salesops còn trong DB nhưng không lên bảng.
  assert.ok(!("v63_salesops" in v63GrantMapOf([{ roleKey: "v63_salesops", permissionKey: "clients.view" }])));
});
