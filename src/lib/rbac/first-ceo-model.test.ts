// node:test — chạy: npx tsx --test src/lib/rbac/first-ceo-model.test.ts
// OGS-168 v2 (Anna 19/12): script tạo tài khoản CEO đầu tiên cho DB mới — chỉ chạy khi có cờ môi trường, DB không phải production,
// DB chưa có CEO đang hoạt động.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIRST_CEO_FLAG, firstCeoDbRefusal, firstCeoEnvRefusal, normalizeCeoName, normalizeCeoUsername } from "./first-ceo-model";

const URL_OK = "postgresql://u:p@localhost:5432/ogs_os_new";
const READY = { activeCeoCount: 0, usernameTaken: false, hasV63CeoRole: true };

test("môi trường: thiếu cờ / cờ khác 1 / thiếu DATABASE_URL / DB production → từ chối; đủ → chạy", () => {
  assert.match(firstCeoEnvRefusal({ DATABASE_URL: URL_OK }) ?? "", new RegExp(FIRST_CEO_FLAG));
  assert.match(firstCeoEnvRefusal({ [FIRST_CEO_FLAG]: "true", DATABASE_URL: URL_OK }) ?? "", new RegExp(FIRST_CEO_FLAG));
  assert.equal(firstCeoEnvRefusal({ [FIRST_CEO_FLAG]: "1" }), "DATABASE_URL trống");
  assert.ok(firstCeoEnvRefusal({ [FIRST_CEO_FLAG]: "1", DATABASE_URL: "không phải url" }));
  assert.equal(firstCeoEnvRefusal({ [FIRST_CEO_FLAG]: "1", DATABASE_URL: URL_OK }), null);
  assert.match(firstCeoEnvRefusal({ [FIRST_CEO_FLAG]: "1", DATABASE_URL: "postgresql://u:p@h:5432/ogs_os" }) ?? "", /production/);
  assert.equal(firstCeoEnvRefusal({ [FIRST_CEO_FLAG]: "1", DATABASE_URL: "postgresql://u:p@h:5432/ogs_os_dev" }), null);
  // Cờ test của OGS-166 không thay được cờ này.
  assert.ok(firstCeoEnvRefusal({ OGS_TEST_ENV: "1", DATABASE_URL: URL_OK }));
});

test("DB: đã có CEO đang hoạt động → từ chối; trùng tên đăng nhập → từ chối; thiếu vai trò v63_ceo → từ chối", () => {
  assert.equal(firstCeoDbRefusal(READY), null);
  assert.match(firstCeoDbRefusal({ ...READY, activeCeoCount: 1 }) ?? "", /đã có 1 tài khoản CEO đang hoạt động/);
  assert.match(firstCeoDbRefusal({ ...READY, usernameTaken: true }) ?? "", /tên đăng nhập đã có/);
  assert.match(firstCeoDbRefusal({ ...READY, hasV63CeoRole: false }) ?? "", /chưa có vai trò CEO/);
});

test("tên đăng nhập / tên hiển thị", () => {
  assert.equal(normalizeCeoUsername("  Anna.CEO "), "anna.ceo");
  assert.equal(normalizeCeoUsername("ab"), null);
  assert.equal(normalizeCeoUsername("có dấu"), null);
  assert.equal(normalizeCeoUsername("a b c"), null);
  assert.equal(normalizeCeoUsername(undefined), null);
  assert.equal(normalizeCeoName("  Anna   Nguyễn "), "Anna Nguyễn");
  assert.equal(normalizeCeoName("   "), null);
  assert.equal(normalizeCeoName("x".repeat(101)), null);
});

test("script: kiểm cờ trước khi mở DB, mật khẩu nhập lúc chạy, gán vai trò qua setV63Role (ghi nhật ký), tài khoản Đang hoạt động", () => {
  const src = readFileSync(join(process.cwd(), "scripts/create-first-ceo.ts"), "utf8");
  assert.ok(src.indexOf("firstCeoEnvRefusal(process.env)") < src.indexOf("new PrismaClient("), "kiểm cờ trước");
  assert.match(src, /askPasswordTwice\(/);
  assert.doesNotMatch(src, /process\.env\.[A-Z_]*PASS/, "không đọc mật khẩu từ biến môi trường");
  assert.match(src, /firstCeoDbRefusal\(/);
  assert.match(src, /setV63Role\(db, \{ actorId: null, userId: user\.id, role: "ceo" \}\)/);
  assert.match(src, /accountStatus: "ACTIVE", roleAssignments/, "chỉ đếm CEO đang hoạt động");
  assert.match(src, /accountStatus: "ACTIVE", jobTitle: "CEO"/, "CEO mới ở Đang hoạt động");
  assert.ok(src.indexOf("firstCeoDbRefusal(") < src.indexOf("db.user.create("), "kiểm DB trước khi ghi");
});
