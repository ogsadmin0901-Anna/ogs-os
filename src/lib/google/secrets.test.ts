// node:test — chạy: npx tsx --test src/lib/google/secrets.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { connectResultPage } from "@/lib/google/connect-page";
import { idTokenEmail } from "@/lib/google/id-token";
import { decryptToken, encryptToken, safeReturnTo, signState, verifyState, type OAuthState } from "@/lib/google/secrets";

const SECRET = "test-secret-1";

test("encryptToken / decryptToken: giải lại đúng, mỗi lần mã khác nhau, sai khoá / bị sửa → null", () => {
  const sealed = encryptToken("1//refresh-token", SECRET);
  assert.match(sealed, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.notEqual(encryptToken("1//refresh-token", SECRET), sealed);
  assert.equal(decryptToken(sealed, SECRET), "1//refresh-token");
  assert.equal(decryptToken(sealed, "other-secret"), null);
  const [v, iv, tag, data] = sealed.split(".");
  const flipped = `${data[0] === "A" ? "B" : "A"}${data.slice(1)}`;
  assert.equal(decryptToken([v, iv, tag, flipped].join("."), SECRET), null);
  assert.equal(decryptToken("plain-token", SECRET), null);
  assert.throws(() => encryptToken("x", ""));
});

const STATE: OAuthState = { userId: "u1", returnTo: "/calendar?date=2026-10-31", nonce: "n1", expiresAt: 2_000 };

test("signState / verifyState: chữ ký đúng mới nhận, hết hạn / sửa nội dung / sai khoá → null", () => {
  const raw = signState(STATE, SECRET);
  assert.deepEqual(verifyState(raw, 1_000, SECRET), STATE);
  assert.equal(verifyState(raw, 2_001, SECRET), null);
  assert.equal(verifyState(raw, 1_000, "other-secret"), null);
  const forged = Buffer.from(JSON.stringify({ ...STATE, userId: "admin" })).toString("base64url");
  assert.equal(verifyState(`${forged}.${raw.split(".")[1]}`, 1_000, SECRET), null);
  assert.equal(verifyState("", 1_000, SECRET), null);
  assert.equal(verifyState(`${raw}.x`, 1_000, SECRET), null);
});

test("safeReturnTo: chỉ đường dẫn nội bộ", () => {
  assert.equal(safeReturnTo("/calendar?view=week"), "/calendar?view=week");
  for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r//evil.com", "calendar", "", null, undefined]) {
    assert.equal(safeReturnTo(bad), "/calendar");
  }
});

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

test("idTokenEmail: email đã xác minh, chữ thường; thiếu / chưa xác minh / hỏng → null", () => {
  assert.equal(idTokenEmail(jwt({ email: "An.Nguyen@Gmail.com", email_verified: true })), "an.nguyen@gmail.com");
  assert.equal(idTokenEmail(jwt({ email: "a@b.vn", email_verified: false })), null);
  assert.equal(idTokenEmail(jwt({ sub: "1" })), null);
  assert.equal(idTokenEmail("not-a-jwt"), null);
  assert.equal(idTokenEmail(null), null);
});

test("connectResultPage: báo opener cùng origin, escape nội dung (không chèn được script)", () => {
  const html = connectResultPage({ ok: false, error: "</script><script>alert(1)</script>" }, "https://qms.arena.vn", "/calendar");
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(html.includes('postMessage(message, "https://qms.arena.vn")'));
  assert.ok(html.includes("/calendar?google=error"));
  const ok = connectResultPage({ ok: true, email: "a@gmail.com" }, "https://qms.arena.vn", "/calendar?view=week");
  assert.ok(ok.includes("Đã kết nối Google: a@gmail.com"));
  assert.ok(ok.includes("/calendar?view=week&google=connected"));
});
