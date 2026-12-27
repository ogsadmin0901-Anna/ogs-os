import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testPasswordProblem, V63_TEST_ACCOUNTS, V63_TEST_TEAM, v63TestAccountsRefusal } from "./v63-test-accounts-model";
import { V63_ROLES } from "./v63-model";

// OGS-166 AC8: script tạo 5 tài khoản test.

test("7 tài khoản (5 vai đơn + vai gộp + Quản lý kinh doanh 2 — OGS-272 đổi v63.salesops sang mgr), tên đăng nhập không trùng; team: manager = mgr, staff thuộc team", () => {
  assert.deepEqual([...new Set(V63_TEST_ACCOUNTS.map((a) => a.role))], [...V63_ROLES]);
  assert.equal(new Set(V63_TEST_ACCOUNTS.map((a) => a.username)).size, 7);
  assert.equal(V63_TEST_ACCOUNTS.find((a) => a.username === "v63.salesops")?.role, "mgr");
  const mgr = V63_TEST_ACCOUNTS.find((a) => a.username === "v63.mgr")!;
  const staff = V63_TEST_ACCOUNTS.find((a) => a.role === "staff")!;
  assert.equal(V63_TEST_TEAM.managerUsername, mgr.username);
  assert.ok((V63_TEST_TEAM.memberUsernames as readonly string[]).includes(staff.username));
});

test("từ chối chạy khi thiếu cờ môi trường test hoặc DB production", () => {
  const url = "postgresql://u:p@db:5432/ogs_os_dev";
  assert.match(v63TestAccountsRefusal({ DATABASE_URL: url }) ?? "", /OGS_TEST_ENV/);
  assert.match(v63TestAccountsRefusal({ OGS_TEST_ENV: "true", DATABASE_URL: url }) ?? "", /OGS_TEST_ENV/);
  assert.match(v63TestAccountsRefusal({ OGS_TEST_ENV: "1" }) ?? "", /DATABASE_URL/);
  assert.match(v63TestAccountsRefusal({ OGS_TEST_ENV: "1", DATABASE_URL: "postgresql://u:p@db:5432/ogs_os" }) ?? "", /production/);
  assert.equal(v63TestAccountsRefusal({ OGS_TEST_ENV: "1", DATABASE_URL: url }), null);
});

test("mật khẩu: ≥ 8 ký tự, không khoảng trắng, 2 lần khớp; câu báo không chứa mật khẩu", () => {
  assert.match(testPasswordProblem("short", "short") ?? "", /8/);
  assert.match(testPasswordProblem("has space 1", "has space 1") ?? "", /khoảng trắng/);
  assert.match(testPasswordProblem("Secret-123", "Secret-124") ?? "", /không khớp/);
  assert.equal(testPasswordProblem("Secret-123", "Secret-123"), null);
  for (const p of ["short", "Secret-123"]) assert.ok(!(testPasswordProblem(p, "x") ?? "").includes(p));
});

test("script: mật khẩu nhập lúc chạy, không in ra log; chạy lại không tạo trùng (upsert theo tên đăng nhập)", () => {
  const src = readFileSync(join(process.cwd(), "scripts/create-v63-test-accounts.ts"), "utf8");
  assert.match(src, /v63TestAccountsRefusal\(process\.env\)/);
  assert.match(src, /askPasswordTwice\(/); // scripts/read-secret.ts (dùng chung với create-first-ceo.ts — OGS-168)
  assert.match(src, /user\.upsert\(\{\s*where: \{ username: account\.username \}/);
  // Không có console.* nào in biến mật khẩu.
  for (const line of src.split("\n").filter((l) => /console\.(log|error|info|warn)/.test(l))) {
    assert.doesNotMatch(line, /password|passwordHash|confirm\b/, line);
  }
  // Đổi vai trò / team qua hàm chung (ghi audit_log).
  assert.match(src, /setV63Role\(db,/);
  assert.match(src, /setTeam\(db,/);
});
