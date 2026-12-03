import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_TOKEN_PREFIX, MOBILE_TOKEN_TTL_SECONDS, mobileBearerToken, signMobileToken, verifyMobileToken } from "./token-format";

const SECRET = "test-secret-khong-dung-that";
const NOW = Date.UTC(2026, 10, 19, 3, 0, 0);

test("token cấp ra có tiền tố, giải lại đúng người, hết hạn sau 30 ngày", () => {
  const { token, expiresAt } = signMobileToken("user_1", NOW, SECRET);
  assert.ok(token.startsWith(MOBILE_TOKEN_PREFIX));
  assert.equal(expiresAt.getTime(), Math.floor(NOW / 1000) * 1000 + MOBILE_TOKEN_TTL_SECONDS * 1000);
  const payload = verifyMobileToken(token, NOW + 1000, SECRET);
  assert.equal(payload?.userId, "user_1");
});

test("quá 30 ngày → từ chối", () => {
  const { token } = signMobileToken("user_1", NOW, SECRET);
  assert.equal(verifyMobileToken(token, NOW + MOBILE_TOKEN_TTL_SECONDS * 1000 - 1000, SECRET)?.userId, "user_1");
  assert.equal(verifyMobileToken(token, NOW + MOBILE_TOKEN_TTL_SECONDS * 1000 + 1000, SECRET), null);
});

test("sai khoá / sửa nội dung / sai khuôn → null", () => {
  const { token } = signMobileToken("user_1", NOW, SECRET);
  assert.equal(verifyMobileToken(token, NOW, "khoa-khac"), null);
  const [body, sig] = token.slice(MOBILE_TOKEN_PREFIX.length).split(".");
  const forged = Buffer.from(JSON.stringify({ u: "admin", i: 1, e: 9_999_999_999 })).toString("base64url");
  assert.equal(verifyMobileToken(`${MOBILE_TOKEN_PREFIX}${forged}.${sig}`, NOW, SECRET), null);
  assert.equal(verifyMobileToken(`${MOBILE_TOKEN_PREFIX}${body}`, NOW, SECRET), null);
  assert.equal(verifyMobileToken(`${MOBILE_TOKEN_PREFIX}${body}.${sig}.x`, NOW, SECRET), null);
  assert.equal(verifyMobileToken(token.slice(MOBILE_TOKEN_PREFIX.length), NOW, SECRET), null);
});

test("thiếu AUTH_SECRET → lỗi máy chủ, không cấp token rỗng khoá", () => {
  assert.throws(() => signMobileToken("user_1", NOW, ""));
});

test("mobileBearerToken chỉ nhận token app", () => {
  const { token } = signMobileToken("user_1", NOW, SECRET);
  assert.equal(mobileBearerToken(`Bearer ${token}`), token);
  assert.equal(mobileBearerToken(`bearer  ${token}`), token);
  assert.equal(mobileBearerToken("Bearer qmsa_" + "x".repeat(43)), null);
  assert.equal(mobileBearerToken(token), null);
  assert.equal(mobileBearerToken(null), null);
});
