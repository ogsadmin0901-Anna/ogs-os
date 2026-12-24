import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientIpOf,
  forgotLookupOf,
  forgotRateKey,
  isSessionRevoked,
  mobileLoginAtMs,
  PASSWORD_MSG,
  resetRequestMessage,
  tempPasswordError,
} from "./password-reset-model";

test("isSessionRevoked: chỉ cắt phiên đăng nhập trước lúc đặt lại", () => {
  const reset = new Date("2026-12-24T05:00:00.000Z");
  assert.equal(isSessionRevoked(reset.getTime() - 1, reset), true);
  assert.equal(isSessionRevoked(reset.getTime(), reset), false);
  assert.equal(isSessionRevoked(reset.getTime() + 5_000, reset), false);
  // Chưa đặt lại lần nào → không cắt, kể cả phiên cũ không có mốc.
  assert.equal(isSessionRevoked(undefined, null), false);
  assert.equal(isSessionRevoked(0, undefined), false);
  // Phiên cũ không có mốc đăng nhập + đã đặt lại → cắt.
  assert.equal(isSessionRevoked(undefined, reset), true);
  assert.equal(isSessionRevoked(Number.NaN, reset), true);
});

test("mobileLoginAtMs: token cấp cùng giây với lúc đặt lại không bị cắt nhầm, token cũ hơn thì bị cắt", () => {
  const reset = new Date("2026-12-24T05:00:00.400Z");
  const sameSecond = Math.floor(reset.getTime() / 1000);
  assert.equal(isSessionRevoked(mobileLoginAtMs(sameSecond), reset), false);
  assert.equal(isSessionRevoked(mobileLoginAtMs(sameSecond - 1), reset), true);
});

test("tempPasswordError: cùng luật độ dài với đổi mật khẩu ở /profile", () => {
  assert.equal(tempPasswordError("12345"), PASSWORD_MSG.tooShort);
  assert.equal(tempPasswordError(""), PASSWORD_MSG.tooShort);
  assert.equal(tempPasswordError(undefined), PASSWORD_MSG.tooShort);
  assert.equal(tempPasswordError("123456"), null);
  assert.equal(tempPasswordError("x".repeat(200)), null);
  assert.equal(tempPasswordError("x".repeat(201)), PASSWORD_MSG.tooLong);
});

test("forgotLookupOf: tên đăng nhập giữ nguyên, email công việc về chữ thường", () => {
  assert.deepEqual(forgotLookupOf("  sang.nhat "), { username: "sang.nhat", workEmail: null });
  assert.deepEqual(forgotLookupOf("Sang@Ogs.VN"), { username: "Sang@Ogs.VN", workEmail: "sang@ogs.vn" });
  assert.equal(forgotLookupOf("   "), null);
  assert.equal(forgotLookupOf(42), null);
  assert.equal(forgotLookupOf("a".repeat(256)), null);
});

test("clientIpOf: X-Real-IP trước, không có thì mục CUỐI của X-Forwarded-For (mục đầu do người gửi tự đặt)", () => {
  assert.equal(clientIpOf("1.2.3.4, 10.0.0.1", " 9.9.9.9 "), "9.9.9.9");
  assert.equal(clientIpOf("1.2.3.4, 10.0.0.1", null), "10.0.0.1");
  assert.equal(clientIpOf("1.2.3.4", ""), "1.2.3.4");
  // Người gửi đổi mục đầu mỗi lần → IP đếm vẫn giữ nguyên.
  assert.equal(clientIpOf("5.6.7.8, 10.0.0.1", undefined), clientIpOf("8.7.6.5, 10.0.0.1", undefined));
  assert.equal(clientIpOf("", undefined), "unknown");
  assert.equal(clientIpOf("x".repeat(100), null).length, 64);
});

test("forgotRateKey: khoá riêng theo IP và theo tài khoản", () => {
  assert.equal(forgotRateKey.ip("1.2.3.4"), "ratelimit:pwreset:ip:1.2.3.4");
  assert.equal(forgotRateKey.account("u1"), "ratelimit:pwreset:user:u1");
});

test("resetRequestMessage: họ tên + tên đăng nhập, không có mật khẩu", () => {
  assert.equal(resetRequestMessage("Nguyễn Sang", "sang@ogs.vn"), "Nguyễn Sang (sang@ogs.vn) yêu cầu đặt lại mật khẩu");
  assert.equal(resetRequestMessage("  ", "sang"), "sang (sang) yêu cầu đặt lại mật khẩu");
});
