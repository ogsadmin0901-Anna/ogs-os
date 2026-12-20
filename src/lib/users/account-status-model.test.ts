// node:test — chạy: npx tsx --test src/lib/users/account-status-model.test.ts
// OGS-168: trạng thái tài khoản Chờ kích hoạt / Đang hoạt động / Đã khóa + luật khóa.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNT_MSG,
  ACCOUNT_STATUSES,
  isLockedStatus,
  isSalarySensitive,
  lockBlocker,
  loginChangeBlocker,
  statusAfterLogin,
  statusWrite,
  STATUS_BADGE,
} from "./account-status-model";

test("đăng nhập lần đầu: Chờ kích hoạt → Đang hoạt động; trạng thái khác giữ nguyên", () => {
  assert.equal(statusAfterLogin("PENDING"), "ACTIVE");
  assert.equal(statusAfterLogin("ACTIVE"), "ACTIVE");
  assert.equal(statusAfterLogin("LOCKED"), "LOCKED");
});

test("chỉ Đã khóa bị chặn đăng nhập (Chờ kích hoạt vẫn đăng nhập để kích hoạt)", () => {
  assert.equal(isLockedStatus("LOCKED"), true);
  assert.equal(isLockedStatus("PENDING"), false);
  assert.equal(isLockedStatus("ACTIVE"), false);
  assert.equal(isLockedStatus(null), false);
});

test("ghi DB: cột locked luôn là bản sao của LOCKED", () => {
  assert.deepEqual(statusWrite("LOCKED"), { accountStatus: "LOCKED", locked: true });
  assert.deepEqual(statusWrite("ACTIVE"), { accountStatus: "ACTIVE", locked: false });
  assert.deepEqual(statusWrite("PENDING"), { accountStatus: "PENDING", locked: false });
});

test("khóa: không tự khóa mình, không khóa Admin / CEO đang hoạt động cuối cùng", () => {
  const base = { actorId: "a", targetId: "b", lastActiveAdmin: false, lastActiveCeo: false };
  assert.equal(lockBlocker(base), null);
  assert.equal(lockBlocker({ ...base, targetId: "a" }), ACCOUNT_MSG.lockSelf);
  assert.equal(lockBlocker({ ...base, lastActiveAdmin: true }), ACCOUNT_MSG.lastAdmin);
  assert.equal(lockBlocker({ ...base, lastActiveCeo: true }), ACCOUNT_MSG.lastCeo);
});

test("nhãn trạng thái: đủ 3 giá trị, khoá nhãn khác nhau", () => {
  assert.deepEqual(Object.keys(STATUS_BADGE).sort(), [...ACCOUNT_STATUSES].sort());
  assert.equal(new Set(Object.values(STATUS_BADGE).map((b) => b.key)).size, 3);
});

const plain = { isCeo: false, roleKeys: ["hr.manage", "users.edit"], salaryAccess: false };

test("tài khoản nhạy cảm lương: CEO, có hr.salary / users.salary_grant / roles.manage, hoặc được bật xem lương riêng", () => {
  assert.equal(isSalarySensitive(plain), false);
  assert.equal(isSalarySensitive({ ...plain, isCeo: true }), true);
  assert.equal(isSalarySensitive({ ...plain, salaryAccess: true }), true);
  for (const k of ["hr.salary", "users.salary_grant", "roles.manage"]) {
    assert.equal(isSalarySensitive({ ...plain, roleKeys: ["hr.manage", k] }), true, k);
  }
});

test("People không đổi được mật khẩu / tên đăng nhập của CEO, HR (có lương) hay người được bật lương — chống chiếm tài khoản", () => {
  const people = { changesLogin: true, actorTrusted: false };
  assert.equal(loginChangeBlocker({ ...people, target: { ...plain, isCeo: true } }), ACCOUNT_MSG.sensitiveLoginDenied);
  assert.equal(loginChangeBlocker({ ...people, target: { ...plain, roleKeys: ["hr.salary"] } }), ACCOUNT_MSG.sensitiveLoginDenied);
  assert.equal(loginChangeBlocker({ ...people, target: { ...plain, salaryAccess: true } }), ACCOUNT_MSG.sensitiveLoginDenied);
  assert.equal(loginChangeBlocker({ ...people, target: { ...plain, roleKeys: ["roles.manage"] } }), ACCOUNT_MSG.sensitiveLoginDenied);
  // Tài khoản thường: People vẫn đặt lại mật khẩu được.
  assert.equal(loginChangeBlocker({ ...people, target: plain }), null);
  // Chỉ sửa tên hiển thị / khóa / vai trò (không đổi mật khẩu, tên đăng nhập) → không chặn.
  assert.equal(loginChangeBlocker({ changesLogin: false, actorTrusted: false, target: { ...plain, isCeo: true } }), null);
  // Admin / CEO đổi được.
  assert.equal(loginChangeBlocker({ changesLogin: true, actorTrusted: true, target: { ...plain, isCeo: true } }), null);
});
