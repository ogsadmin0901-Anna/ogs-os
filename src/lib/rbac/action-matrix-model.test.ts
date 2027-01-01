// node:test — chạy: node --import tsx --test src/lib/rbac/action-matrix-model.test.ts
// OGS-421 (G2): bảng 5 cột chỉ là cách hiện — mọi mã quyền của catalog rơi vào đúng 1 cột hoặc nhóm "Khác"; ô không có mã → "—";
// 1 tài khoản nhiều vai → quyền gộp.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLICIT_ONLY_PERMISSIONS, PERMISSION_MODULES, PERMISSIONS } from "./catalog";
import {
  actionMatrix,
  cellState,
  matrixSubjectValue,
  mergedGrantSet,
  parseMatrixSubject,
  permissionBucket,
  roleGrantSet,
} from "./action-matrix-model";

test("xếp cột theo đuôi mã + ngoại lệ theo nhãn catalog", () => {
  assert.equal(permissionBucket("users.view"), "view");
  assert.equal(permissionBucket("work_items.view_all"), "view");
  assert.equal(permissionBucket("ceo.overview"), "view");
  assert.equal(permissionBucket("goals.create"), "create");
  assert.equal(permissionBucket("client.create"), "create");
  assert.equal(permissionBucket("goals.edit_own"), "edit");
  assert.equal(permissionBucket("hr.manage"), "edit");
  assert.equal(permissionBucket("task.approve_final"), "approve");
  assert.equal(permissionBucket("ot.approve"), "approve");
  assert.equal(permissionBucket("ot.period.lock"), "approve");
  assert.equal(permissionBucket("finance.bank.sheet"), "export");
  assert.equal(permissionBucket("ot.report"), "export");
  assert.equal(permissionBucket("goals.delete"), "other");
  assert.equal(permissionBucket("users.salary_grant"), "other");
  assert.equal(permissionBucket("hr.salary"), "other");
});

test("mọi mã trong catalog có đúng 1 chỗ, không mất mã nào (nguồn quyền giữ nguyên)", () => {
  const rows = actionMatrix(PERMISSIONS, new Set(), PERMISSION_MODULES.map((m) => m.key));
  const placed = rows.flatMap((r) => [...Object.values(r.cells).flatMap((c) => c.keys), ...r.other.keys]);
  assert.equal(placed.length, new Set(PERMISSIONS.map((p) => p.key)).size);
  assert.deepEqual([...placed].sort(), [...new Set(PERMISSIONS.map((p) => p.key))].sort());
  // Thứ tự module theo danh mục.
  const order = PERMISSION_MODULES.map((m) => m.key).filter((m) => rows.some((r) => r.module === m));
  assert.deepEqual(
    rows.map((r) => r.module),
    order,
  );
});

test("trạng thái ô: — / không / một phần / đủ", () => {
  const perms = [
    { key: "goals.view", module: "goals" },
    { key: "goals.edit_own", module: "goals" },
    { key: "goals.edit", module: "goals" },
    { key: "goals.delete", module: "goals" },
  ];
  const [row] = actionMatrix(perms, new Set(["goals.view", "goals.edit_own"]));
  assert.equal(cellState(row.cells.view), "full");
  assert.equal(cellState(row.cells.edit), "partial");
  assert.equal(cellState(row.cells.create), "na");
  assert.equal(cellState(row.cells.approve), "na");
  assert.equal(cellState(row.cells.export), "na");
  assert.equal(cellState(row.other), "none");
});

test("vai Admin = mọi quyền trừ quyền chỉ gán; nhiều vai → quyền gộp (TASK-0383)", () => {
  const all = PERMISSIONS.map((p) => p.key);
  const admin = roleGrantSet({ id: "a", isAdmin: true, permKeys: [] }, all, EXPLICIT_ONLY_PERMISSIONS);
  assert.ok(admin.has("users.view"));
  assert.ok(!admin.has("users.salary_grant"), "Admin không tự có quyền cấp lương");
  const roles = [
    { id: "fin", isAdmin: false, permKeys: ["finance.view"] },
    { id: "ppl", isAdmin: false, permKeys: ["people.view", "users.view"] },
  ];
  assert.deepEqual([...mergedGrantSet(["fin", "ppl", "gone"], roles, all, EXPLICIT_ONLY_PERMISSIONS)].sort(), ["finance.view", "people.view", "users.view"]);
});

test("giá trị ô chọn Xem theo", () => {
  assert.deepEqual(parseMatrixSubject(matrixSubjectValue({ kind: "user", id: "u1" })), { kind: "user", id: "u1" });
  assert.deepEqual(parseMatrixSubject("role:r1"), { kind: "role", id: "r1" });
  assert.equal(parseMatrixSubject("x"), null);
});
