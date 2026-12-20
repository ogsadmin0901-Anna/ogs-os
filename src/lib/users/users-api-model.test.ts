// node:test — chạy: npx tsx --test src/lib/users/users-api-model.test.ts
// OGS-168: API quản lý tài khoản — câu lỗi ActionError → mã HTTP (thiếu quyền = 403).
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiStatusOf } from "./users-api-model";
import { ACCOUNT_MSG } from "./account-status-model";
import { REASSIGN_MSG } from "./reassign-model";

test("thiếu quyền → 403 (requirePermission + chỉ CEO cấp quyền lương + hàng chờ + đổi vai trò)", () => {
  assert.equal(apiStatusOf("Permission denied: users.view"), 403);
  assert.equal(apiStatusOf("Permission denied: users.edit"), 403);
  assert.equal(apiStatusOf(ACCOUNT_MSG.salaryDenied), 403);
  assert.equal(apiStatusOf(ACCOUNT_MSG.reassignDenied), 403);
  assert.equal(apiStatusOf(ACCOUNT_MSG.roleChangeDenied), 403);
  assert.equal(apiStatusOf(ACCOUNT_MSG.createRoleDenied), 403);
  assert.equal(apiStatusOf(ACCOUNT_MSG.adminOnlyTarget), 403);
  assert.equal(apiStatusOf(ACCOUNT_MSG.sensitiveLoginDenied), 403);
});

test("chưa đăng nhập / bị khóa → 401; không thấy → 404; đã xử lý / trùng → 409; dữ liệu sai → 400", () => {
  assert.equal(apiStatusOf("Unauthorized"), 401);
  assert.equal(apiStatusOf("Account is locked"), 401);
  assert.equal(apiStatusOf("User not found"), 404);
  assert.equal(apiStatusOf(REASSIGN_MSG.notFound), 404);
  assert.equal(apiStatusOf(REASSIGN_MSG.alreadyDone), 409);
  assert.equal(apiStatusOf(REASSIGN_MSG.taskTaken), 409);
  assert.equal(apiStatusOf("Tên đăng nhập đã tồn tại"), 409);
  assert.equal(apiStatusOf(ACCOUNT_MSG.lockSelf), 400);
  assert.equal(apiStatusOf(ACCOUNT_MSG.lastCeo), 400);
  assert.equal(apiStatusOf("Dữ liệu không hợp lệ"), 400);
});
