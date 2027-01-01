// node:test — chạy: node --import tsx --test src/lib/audit/audit-model.test.ts
// OGS-421: nhật ký thay đổi quyền / tài khoản — lọc trường nhạy cảm, "đổi gì", nhận câu "không có quyền".
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUDIT_ACTIONS,
  auditActionMessageId,
  auditChanges,
  auditTargetIds,
  isDenialMessage,
  isKnownAuditAction,
  ROLE_HISTORY_ACTIONS,
  ROLE_HISTORY_USER_ACTIONS,
  sanitizeAuditValue,
} from "./audit-model";
import { AUDIT_ACTION } from "@/lib/rbac/v63-model";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";

test("hành động OGS-166 giữ nguyên chuỗi đã ghi trong DB", () => {
  for (const value of Object.values(AUDIT_ACTION)) assert.ok(isKnownAuditAction(value), value);
  assert.equal(AUDIT_ACTIONS.v63RoleSet, "user.v63_role.set");
});

test("mỗi hành động có tên hiện ở cả vi và en", () => {
  const viActions = (vi as unknown as { components: { audit: { history: { action: Record<string, string> } } } }).components.audit.history.action;
  const enActions = (en as unknown as { components: { audit: { history: { action: Record<string, string> } } } }).components.audit.history.action;
  for (const action of Object.values(AUDIT_ACTIONS)) {
    const id = auditActionMessageId(action);
    assert.ok(viActions[id], `vi thiếu ${id}`);
    assert.ok(enActions[id], `en thiếu ${id}`);
  }
});

test("sanitizeAuditValue bỏ mật khẩu, token, secret, số lương — giữ cờ salaryAccess, mã vai / quyền", () => {
  const clean = sanitizeAuditValue({
    password: "x",
    passwordHash: "y",
    token: "t",
    agentToken: "t2",
    apiKey: "k",
    secret: "s",
    salary: 20_000_000,
    baseSalary: 1,
    amount: 5,
    salaryAccess: true,
    role: "DEV",
    v63Roles: ["ppl", "fin"],
    nested: { refreshToken: "r", permission: "users.view" },
    list: [{ accessToken: "a", ok: 1 }],
  });
  assert.deepEqual(clean, {
    salaryAccess: true,
    role: "DEV",
    v63Roles: ["ppl", "fin"],
    nested: { permission: "users.view" },
    list: [{ ok: 1 }],
  });
  assert.equal(sanitizeAuditValue(null), null);
  assert.equal(sanitizeAuditValue(undefined), null);
  assert.equal((sanitizeAuditValue("a".repeat(300)) as string).length, 201);
});

test("auditChanges: giá trị trước → sau; tạo / xoá hiện 1 phía; bỏ mã dòng kỹ thuật", () => {
  assert.deepEqual(auditChanges({ accountStatus: "ACTIVE" }, { accountStatus: "LOCKED", queuedTasks: 2 }), [
    { field: "accountStatus", before: "ACTIVE", after: "LOCKED" },
    { field: "queuedTasks", before: null, after: "2" },
  ]);
  assert.deepEqual(auditChanges(null, { username: "an", role: "DEV" }), [
    { field: "username", before: null, after: "an" },
    { field: "role", before: null, after: "DEV" },
  ]);
  assert.deepEqual(auditChanges({ username: "an" }, null), [{ field: "username", before: "an", after: null }]);
  // Ô ma trận: mã quyền giống nhau ở 2 phía vẫn hiện (để biết quyền nào).
  assert.deepEqual(auditChanges({ roleKey: "hr", permission: "users.view", granted: false }, { roleKey: "hr", permission: "users.view", granted: true }), [
    { field: "roleKey", before: null, after: "hr" },
    { field: "permission", before: null, after: "users.view" },
    { field: "granted", before: "false", after: "true" },
  ]);
  assert.deepEqual(auditChanges(null, { permission: "hr.view", userPermissionId: "up1", grantedAt: "2027-01-01" }), [
    { field: "permission", before: null, after: "hr.view" },
  ]);
  assert.deepEqual(auditChanges({ roles: ["qa"] }, { roles: ["qa", "dev"] }), [{ field: "roles", before: "qa", after: "qa, dev" }]);
  // Mật khẩu không bao giờ lọt ra "đổi gì".
  assert.deepEqual(auditChanges({ password: "a" }, { password: "b", credentialChanged: true }), [{ field: "credentialChanged", before: null, after: "true" }]);
});

test("auditTargetIds: người làm + người / vai bị đổi", () => {
  assert.deepEqual(
    auditTargetIds([
      { entityType: "user", entityId: "u1", actorId: "a1" },
      { entityType: "role", entityId: "r1", actorId: "a1" },
      { entityType: "team", entityId: "t1", actorId: null },
    ]),
    { userIds: ["a1", "u1"], roleIds: ["r1"] },
  );
});

test("khối Lịch sử của mục Quyền theo vai trò gồm sửa ô ma trận và gán vai", () => {
  assert.ok(ROLE_HISTORY_ACTIONS.includes(AUDIT_ACTIONS.rolePermissionGrant));
  assert.ok(ROLE_HISTORY_ACTIONS.includes(AUDIT_ACTIONS.rolePermissionRevoke));
  assert.ok(ROLE_HISTORY_ACTIONS.includes(AUDIT_ACTIONS.userRolesSet));
  assert.ok(ROLE_HISTORY_ACTIONS.includes(AUDIT_ACTIONS.v63RoleSet));
});

test("khối Lịch sử của mục Quyền theo vai trò gồm cả xoá tài khoản (người đã xoá không còn khung chi tiết)", () => {
  assert.ok(ROLE_HISTORY_USER_ACTIONS.includes(AUDIT_ACTIONS.userDelete));
  assert.ok(ROLE_HISTORY_USER_ACTIONS.includes(AUDIT_ACTIONS.userRolesSet));
  assert.ok(ROLE_HISTORY_USER_ACTIONS.includes(AUDIT_ACTIONS.v63RoleSet));
  // Khoá / mở khoá, quyền xem lương… chỉ ở khung chi tiết người dùng.
  assert.ok(!ROLE_HISTORY_USER_ACTIONS.includes(AUDIT_ACTIONS.userLock));
  assert.ok(!ROLE_HISTORY_USER_ACTIONS.includes(AUDIT_ACTIONS.userSalaryAccessSet));
});

test("isDenialMessage: requirePermission + danh sách câu cấm; câu lỗi dữ liệu không tính", () => {
  const denials = new Set(["Chỉ CEO được cấp / thu quyền xem lương"]);
  assert.equal(isDenialMessage("Permission denied: users.edit", denials), true);
  assert.equal(isDenialMessage("Chỉ CEO được cấp / thu quyền xem lương", denials), true);
  assert.equal(isDenialMessage("Tên đăng nhập đã tồn tại", denials), false);
});
