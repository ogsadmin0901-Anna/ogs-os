import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isCrossSite, loginFailureOf, loginInputOf } from "./api-v1-auth-model";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("AC6: mã lỗi đăng nhập → HTTP (sai mật khẩu 401, bị khoá 403, quá nhiều lần 429)", () => {
  assert.deepEqual(loginFailureOf("credentials"), { error: "invalid_credentials", status: 401 });
  assert.deepEqual(loginFailureOf(undefined), { error: "invalid_credentials", status: 401 });
  assert.deepEqual(loginFailureOf("account_locked"), { error: "account_locked", status: 403 });
  assert.deepEqual(loginFailureOf("too_many_attempts"), { error: "too_many_attempts", status: 429 });
});

test("đọc thân đăng nhập: sai kiểu → chuỗi rỗng; tên đăng nhập bỏ khoảng trắng 2 đầu", () => {
  assert.deepEqual(loginInputOf({ username: " an ", password: " p " }), { username: "an", password: " p " });
  assert.deepEqual(loginInputOf({ username: 1, password: null }), { username: "", password: "" });
  assert.deepEqual(loginInputOf(null), { username: "", password: "" });
  assert.deepEqual(loginInputOf(["x"]), { username: "", password: "" });
});

test("chặn gọi chéo nguồn từ trình duyệt; không có Origin (app / curl) → cho qua", () => {
  assert.equal(isCrossSite(null, "os.ogs.vn"), false);
  assert.equal(isCrossSite("https://os.ogs.vn", "os.ogs.vn"), false);
  assert.equal(isCrossSite("https://evil.example", "os.ogs.vn"), true);
  assert.equal(isCrossSite("not a url", "os.ogs.vn"), true);
});

test("API v1: đăng nhập dùng chung NextAuth (không tạo phiên khi sai), /me 401 khi chưa đăng nhập, không đặt dưới /api/auth", () => {
  const login = read("src/app/api/v1/auth/login/route.ts");
  assert.match(login, /signIn\("credentials", \{ username, password, redirect: false \}\)/);
  assert.match(login, /err instanceof CredentialsSignin/);
  const logout = read("src/app/api/v1/auth/logout/route.ts");
  assert.match(logout, /signOut\(\{ redirect: false \}\)/);
  const me = read("src/app/api/v1/me/route.ts");
  assert.match(me, /if \(!session\) return unauthorizedJson\(\)/);
  const middleware = read("src/middleware.ts");
  assert.match(middleware, /path\.startsWith\("\/api\/v1\/auth\/"\) \|\| path === "\/api\/v1\/me"/);
});

test("AC4: API Clients kiểm clients.view ở máy chủ trước khi đọc dữ liệu → 403 { error: 'forbidden' }", () => {
  // OGS-169: GET /clients dùng khung apiV1Route + listClients — quyền clients.view kiểm trong handler, trước khi đọc khách.
  const src = read("src/app/api/v1/clients/route.ts");
  const guard = src.indexOf('hasAnyPermission(session.user.id, ["clients.view"])');
  assert.ok(guard > 0);
  assert.match(src, /throw new ApiV1Error\(403, FORBIDDEN_BODY\.error\)/);
  assert.ok(guard < src.indexOf("listClients("), "kiểm quyền trước khi đọc khách");
  const helper = read("src/lib/rbac/forbidden.ts");
  assert.match(helper, /FORBIDDEN_BODY = \{ error: "forbidden" \}/);
  assert.match(helper, /status: 403/);
});
