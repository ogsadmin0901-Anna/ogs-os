// node:test — chạy: node --import tsx --test src/lib/users/account-audit-guard.test.ts
// OGS-421 — kiểm máy chủ (đọc mã nguồn action + luật thuần, không cần DB):
//  AC1 chống tự nâng quyền / gán CEO / bật quyền xem lương khi gọi thẳng API → từ chối (403) + ghi lần bị từ chối;
//  AC2 khoá đưa việc vào Hàng chờ, khoá người không còn việc vẫn ghi; AC3 chặn xoá người còn chấm công / OT;
//  AC4 mọi chỗ ghi quyền / tài khoản gọi hàm ghi nhật ký dùng chung.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNT_MSG, deleteHistoryBlocker } from "./account-status-model";
import { apiStatusOf, PERMISSION_DENIAL_MESSAGES } from "./users-api-model";
import {
  ADMIN_ROLE_ONLY,
  CEO_ONLY_GRANT,
  SELF_ASSIGN_DENIED,
  SELF_PERMISSION_DENIED,
  SELF_USER_PERMISSION_DENIED,
  selfPermissionBlock,
  selfUserPermissionBlock,
} from "@/lib/rbac/role-admin-model";
import { V63_ROLE_EDIT_DENIED } from "./v63-role-field-model";
import { SERVER_ERROR_SOURCES } from "@/i18n/server-error-sources";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

/** Thân 1 hàm (từ "function <name>(" tới hàm cấp ngoài kế tiếp). */
function body(src: string, name: string): string {
  const start = src.search(new RegExp(`\\n(export )?async function ${name}\\(`));
  assert.ok(start >= 0, `không thấy hàm ${name}`);
  const rest = src.slice(start + 1);
  const next = rest.slice(1).search(/\n(export )?(async )?function |\nconst |\n\/\*\*/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const USERS = read("src/actions/users.ts");
const ROLES = read("src/actions/roles.ts");
const V63 = read("src/actions/v63-access.ts");
const V63_ADMIN = read("src/lib/rbac/v63-admin.ts");
const AGENTS = read("src/actions/agents.ts");
const HR_ACCOUNT = read("src/lib/hr/account.ts");
const HR_EMPLOYEES = read("src/actions/hr-employees.ts");

test("AC3: còn chấm công hoặc OT → chặn xoá, câu báo gợi ý Khoá tài khoản; không còn → xoá được", () => {
  assert.equal(deleteHistoryBlocker({ attendanceLogs: 1, otRequests: 0 }), ACCOUNT_MSG.deleteHasHistory);
  assert.equal(deleteHistoryBlocker({ attendanceLogs: 0, otRequests: 3 }), ACCOUNT_MSG.deleteHasHistory);
  assert.equal(deleteHistoryBlocker({ attendanceLogs: 0, otRequests: 0 }), null);
  assert.match(ACCOUNT_MSG.deleteHasHistory, /chấm công hoặc OT/);
  assert.match(ACCOUNT_MSG.deleteHasHistory, /Khoá tài khoản/);
  assert.ok(Object.values(SERVER_ERROR_SOURCES).includes(ACCOUNT_MSG.deleteHasHistory), "có bản dịch");
  assert.equal(apiStatusOf(ACCOUNT_MSG.deleteHasHistory), 409);
});

test("AC3: deleteUser đếm chấm công + OT TRƯỚC khi xoá, trong cùng transaction; khoá ngoại ở DB không đổi", () => {
  const del = body(USERS, "deleteUser");
  const count = del.indexOf("tx.attendanceLog.count");
  const ot = del.indexOf("tx.otRequest.count");
  const remove = del.indexOf("tx.user.delete");
  assert.ok(count > 0 && ot > 0 && remove > count && remove > ot, "đếm trước khi xoá");
  assert.match(del, /deleteHistoryBlocker\(/);
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /@relation\("AttendanceLogUser", fields: \[userId\], references: \[id\], onDelete: Cascade\)/);
  assert.match(schema, /@relation\("OtRequestUser", fields: \[userId\], references: \[id\], onDelete: Cascade\)/);
});

test("AC1: câu 'không có quyền' → 403 ở API (tự đổi vai, gán CEO, quyền xem lương, tự thêm quyền qua ma trận)", () => {
  for (const msg of [
    ACCOUNT_MSG.selfRoleDenied,
    ACCOUNT_MSG.roleChangeDenied,
    ACCOUNT_MSG.salaryDenied,
    ACCOUNT_MSG.adminOnlyRole,
    CEO_ONLY_GRANT,
    V63_ROLE_EDIT_DENIED,
    SELF_PERMISSION_DENIED,
    SELF_USER_PERMISSION_DENIED,
    ADMIN_ROLE_ONLY,
    "Permission denied: roles.manage",
  ]) {
    assert.equal(apiStatusOf(msg), 403, msg);
  }
  assert.equal(SELF_ASSIGN_DENIED, ACCOUNT_MSG.selfRoleDenied);
  assert.ok(PERMISSION_DENIAL_MESSAGES.has(SELF_PERMISSION_DENIED));
  assert.ok(Object.values(SERVER_ERROR_SOURCES).includes(SELF_PERMISSION_DENIED), "có bản dịch");
  assert.ok(PERMISSION_DENIAL_MESSAGES.has(SELF_USER_PERMISSION_DENIED));
  assert.ok(Object.values(SERVER_ERROR_SOURCES).includes(SELF_USER_PERMISSION_DENIED), "có bản dịch");
});

test("AC1: quyền riêng theo người — người có roles.manage không phải Admin / CEO không tự cấp cho chính mình (gọi thẳng action)", () => {
  const base = { granted: true, isSelf: true, actorIsAdmin: false, actorIsCeo: false };
  assert.equal(selfUserPermissionBlock(base), SELF_USER_PERMISSION_DENIED);
  assert.equal(selfUserPermissionBlock({ ...base, granted: false }), null, "tự thu bớt được");
  assert.equal(selfUserPermissionBlock({ ...base, isSelf: false }), null, "cấp cho người khác theo roles.manage như cũ");
  assert.equal(selfUserPermissionBlock({ ...base, actorIsAdmin: true }), null, "Admin như hiện tại");
  assert.equal(selfUserPermissionBlock({ ...base, actorIsCeo: true }), null, "CEO như hiện tại");
  const grant = body(V63, "grantUserPermission");
  assert.match(grant, /targetId === session\.user\.id/);
  assert.match(grant, /selfUserPermissionBlock\(\{ granted: true, isSelf: true, actorIsAdmin, actorIsCeo \}\)/);
  assert.match(grant, /isAdminUser\(session\.user\.id\)/);
  // Chặn nằm TRONG withDeniedAudit (lần bị chặn ghi access.denied) và TRƯỚC khi ghi quyền.
  assert.ok(grant.indexOf("withDeniedAudit(") < grant.indexOf("selfUserPermissionBlock("));
  assert.ok(grant.indexOf("selfUserPermissionBlock(") < grant.indexOf("core.grantPermission("));
});

test("AC1: luật chống tự thêm quyền qua ma trận — chỉ chặn người không phải Admin / CEO bật ô cho vai mình đang giữ", () => {
  const base = { granted: true, actorHoldsRole: true, actorIsAdmin: false, actorIsCeo: false };
  assert.equal(selfPermissionBlock(base), SELF_PERMISSION_DENIED);
  assert.equal(selfPermissionBlock({ ...base, granted: false }), null, "gỡ bớt quyền của mình được");
  assert.equal(selfPermissionBlock({ ...base, actorHoldsRole: false }), null, "vai người khác");
  assert.equal(selfPermissionBlock({ ...base, actorIsAdmin: true }), null, "Admin như hiện tại");
  assert.equal(selfPermissionBlock({ ...base, actorIsCeo: true }), null, "CEO như hiện tại");
  assert.match(body(ROLES, "setRolePermission"), /selfPermissionBlock\(/);
});

test("AC1: máy chủ kiểm ở từng action (không chỉ ẩn nút) — tự đổi vai, gán CEO, quyền xem lương", () => {
  // Tự đổi loại tài khoản của mình: chỉ Admin.
  assert.match(body(USERS, "assertCanChangeRole"), /target\.id === session\.user\.id && !isSystemAdmin\(session\)\) throw new ActionError\(SELF_ROLE_DENIED\)/);
  // Quyền xem lương: chỉ CEO.
  assert.match(body(USERS, "setSalaryAccess"), /can\(session\.user\.id, "users\.salary_grant"\)\)\) throw new ActionError\(ACCOUNT_MSG\.salaryDenied\)/);
  // Vai V6.3: chỉ Admin / CEO đổi; vai CEO chỉ CEO gán / gỡ.
  const v63 = body(V63, "setUserV63Roles");
  assert.match(v63, /assertV63RoleEditor\(session\)/);
  assert.match(v63, /assertCeoV63Change\(/);
  // Gán vai trò: không tự đổi vai của mình (trừ Admin), vai CEO chỉ CEO.
  const assign = body(ROLES, "assignUserRoles");
  assert.match(assign, /targetId === session\.user\.id && !actorIsAdmin\) throw new ActionError\(SELF_ASSIGN_DENIED\)/);
  assert.match(assign, /ceoOnlyAssignBlock\(/);
  // API gọi lại đúng action (cùng kiểm quyền).
  assert.match(read("src/app/api/users/[id]/role/route.ts"), /changeUserRole\(/);
  assert.match(read("src/app/api/users/[id]/permissions/salary/route.ts"), /setSalaryAccess\(/);
  assert.match(read("src/app/api/users/[id]/v63-role/route.ts"), /setUserV63Role/);
});

test("AC1: lần bị từ chối vẫn ghi nhật ký — action công khai bọc withDeniedAudit", () => {
  for (const name of ["createUser", "updateUser", "resetUserPassword", "lockUser", "unlockUser", "setSalaryAccess", "deleteUser"]) {
    assert.match(body(USERS, name), /withDeniedAudit\(/, `users.${name}`);
  }
  for (const name of ["createRole", "setRolePermission", "assignUserRoles", "updateRole", "deleteRole"]) {
    assert.match(body(ROLES, name), /withDeniedAudit\(/, `roles.${name}`);
  }
  for (const name of ["setUserV63Roles", "grantUserPermission", "revokeUserPermission"]) {
    assert.match(body(V63, name), /withDeniedAudit\(/, `v63-access.${name}`);
  }
});

test("AC4: mọi chỗ ghi quyền / tài khoản gọi hàm ghi nhật ký dùng chung, đúng hành động", () => {
  const expect: [string, string, string][] = [
    [USERS, "createUser", "userCreate"],
    [USERS, "updateUser", "userRoleSet"],
    [USERS, "updateUser", "userLoginSet"],
    [USERS, "resetUserPassword", "userPasswordReset"],
    [USERS, "lockUser", "userLock"],
    [USERS, "unlockUser", "userUnlock"],
    [USERS, "setSalaryAccess", "userSalaryAccessSet"],
    [USERS, "deleteUser", "userDelete"],
    [ROLES, "createRole", "roleCreate"],
    [ROLES, "updateRole", "roleUpdate"],
    [ROLES, "deleteRole", "roleDelete"],
    [ROLES, "setRolePermission", "rolePermissionGrant"],
    [ROLES, "setRolePermission", "rolePermissionRevoke"],
    [ROLES, "assignUserRoles", "userRolesSet"],
  ];
  for (const [src, fn, action] of expect) {
    const b = body(src, fn);
    assert.match(b, /writeAuditLog\(/, fn);
    assert.ok(b.includes(`AUDIT_ACTIONS.${action}`), `${fn} → ${action}`);
  }
  // V6.3 (vai, team, quyền riêng) đi qua hàm chung.
  assert.match(V63_ADMIN, /await writeAuditLog\(tx, entry\)/);
  assert.doesNotMatch(V63_ADMIN, /tx\.auditLog\.create/);
  // Tạo user: tạo + đồng bộ vai + nhật ký chung 1 transaction.
  const create = body(USERS, "createUser");
  assert.match(create, /db\.\$transaction\(async \(tx\)/);
  assert.match(create, /writeAuditLog\(tx, \{/);
  assert.match(create, /syncEnumRoleAssignment\(created\.id, validated\.role, null, tx\)/);
  // Tạo tài khoản ở bước 5 hồ sơ nhân viên (HR) cũng ghi user.create, cùng transaction, có người làm.
  const login = body(HR_ACCOUNT, "createLoginAccount");
  assert.match(login, /writeAuditLog\(tx, \{/);
  assert.ok(login.includes("AUDIT_ACTIONS.userCreate"));
  assert.match(login, /actorId: input\.actorId/);
  assert.doesNotMatch(login.slice(login.indexOf("writeAuditLog")), /password/i, "không ghi mật khẩu");
  assert.match(HR_EMPLOYEES, /createLoginAccount\(tx, \{\n\s*actorId,/);
  // Bật / tắt Toàn quyền cho Agent AI ghi đổi vai.
  const agent = body(AGENTS, "setAgentFullAccess");
  assert.match(agent, /writeAuditLog\(tx, \{/);
  assert.ok(agent.includes("AUDIT_ACTIONS.userRoleSet"));
  // Không ghi mật khẩu vào nhật ký.
  assert.doesNotMatch(body(USERS, "updateUser").slice(body(USERS, "updateUser").indexOf("userLoginSet")), /password: validated\.password/);
});

test("AC2: khoá đưa việc đang mở vào Hàng chờ (không đổi người làm), khoá người không còn việc vẫn ghi; mở khoá ghi", () => {
  const lock = body(USERS, "lockUser");
  assert.match(lock, /enqueueOpenTasks\(tx, target\.id\)/);
  assert.match(lock, /target\.accountStatus !== "LOCKED" \|\| count > 0/);
  assert.match(body(USERS, "unlockUser"), /statusWrite\("ACTIVE"\)/);
});

test("AC6: /users, /roles chuyển về /hr/accounts, /hr/roles; Agent AI (/users/agents) giữ nguyên", () => {
  assert.match(read("src/app/(dashboard)/users/page.tsx"), /redirect\(HR_HREF\.accounts\)/);
  assert.match(read("src/app/(dashboard)/roles/page.tsx"), /redirect\(HR_HREF\.roles\)/);
  assert.doesNotMatch(read("src/app/(dashboard)/users/agents/page.tsx"), /HR_HREF/);
});
