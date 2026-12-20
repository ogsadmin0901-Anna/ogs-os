import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertRef,
  assertRepoFullName,
  decideRepoAccess,
  decideRepoRead,
  decodeTextContent,
  normalizeRepoPath,
  normalizeSearchQuery,
  reposOwnedBy,
  treeUnder,
  type TreeItem,
} from "./model";

test("quyền đọc repo tổng: repo agent mở cho mọi người, còn lại cần ít nhất 1 dòng nối qua được", () => {
  assert.equal(decideRepoAccess(true, []), true, "repo agent đang bật");
  assert.equal(decideRepoAccess(false, []), false, "không agent, không nối = đóng");
  const denied = { securityLevelId: null, spaceReadable: false, levelMember: false };
  const ok = { securityLevelId: null, spaceReadable: true, levelMember: false };
  const privateNotMember = { securityLevelId: "lvl", spaceReadable: true, levelMember: false };
  assert.equal(decideRepoAccess(false, [denied, privateNotMember]), false);
  assert.equal(decideRepoAccess(false, [denied, ok]), true, "1 space qua được là đủ");
});

test("cây thư mục: mặc định 1 cấp, thư mục trước; recursive lấy mọi cấp dưới path", () => {
  const items: TreeItem[] = [
    { path: "README.md", type: "file", size: 10 },
    { path: "src", type: "dir", size: null },
    { path: "src/app", type: "dir", size: null },
    { path: "src/app/page.tsx", type: "file", size: 5 },
    { path: "src/index.ts", type: "file", size: 3 },
    { path: "srcx.ts", type: "file", size: 1 },
  ];
  assert.deepEqual(treeUnder(items, "", false).map((e) => e.path), ["src", "README.md", "srcx.ts"]);
  assert.deepEqual(treeUnder(items, "src", false).map((e) => e.path), ["src/app", "src/index.ts"]);
  assert.deepEqual(treeUnder(items, "src", true).map((e) => e.path), ["src/app", "src/app/page.tsx", "src/index.ts"]);
});

test("repo phải dạng owner/repo", () => {
  assert.equal(assertRepoFullName(" Arena-Billiard/arena-qms "), "Arena-Billiard/arena-qms");
  for (const bad of ["arena-qms", "a/b/c", "owner/../x", "owner/repo;rm", "/repo", "owner/"]) {
    assert.throws(() => assertRepoFullName(bad), /owner\/repo/, bad);
  }
});

test("nhánh / ref: chặn .. và ký tự lạ", () => {
  assert.equal(assertRef("develop"), "develop");
  assert.equal(assertRef("feature/abc-1"), "feature/abc-1");
  for (const bad of ["../main", "a..b", "/main", "main/", "a b", "x?y=1"]) {
    assert.throws(() => assertRef(bad), /không hợp lệ/, bad);
  }
});

test("đường dẫn file: tương đối, không .. và không //", () => {
  assert.equal(normalizeRepoPath("./src/lib/"), "src/lib");
  assert.equal(normalizeRepoPath(""), "");
  for (const bad of ["/etc/passwd", "src/../../x", "src//lib", "a\\b", "x\u0000y"]) {
    assert.throws(() => normalizeRepoPath(bad), /không hợp lệ/, bad);
  }
});

test("tìm code: không cho qualifier repo:/org: trong chữ tìm", () => {
  assert.equal(normalizeSearchQuery("  createWorkItem "), "createWorkItem");
  assert.throws(() => normalizeSearchQuery("repo:other/x foo"), /repo:/);
  assert.throws(() => normalizeSearchQuery("org:Arena-Billiard foo"), /org:/);
  assert.throws(() => normalizeSearchQuery("a"), /2 đến/);
});

test("quyền đọc repo: đóng mặc định; cần space; cần thành viên security level nếu có", () => {
  assert.equal(decideRepoRead(null, true, true), false, "không có dòng nối = đóng");
  assert.equal(decideRepoRead({ securityLevelId: null }, false, false), false, "không đọc được space = đóng");
  assert.equal(decideRepoRead({ securityLevelId: null }, true, false), true, "thành viên space, repo chung");
  assert.equal(decideRepoRead({ securityLevelId: "lvl" }, true, false), false, "dự án riêng tư: không phải thành viên");
  assert.equal(decideRepoRead({ securityLevelId: "lvl" }, true, true), true, "dự án riêng tư: thành viên");
});

test("giải mã nội dung base64: file text OK, file nhị phân → null", () => {
  assert.equal(decodeTextContent(Buffer.from("xin chào\n", "utf8").toString("base64")), "xin chào\n");
  assert.equal(decodeTextContent(Buffer.from([0x89, 0x50, 0x00, 0x47]).toString("base64")), null);
});

test("repo của tài khoản cá nhân: chỉ giữ repo đúng chủ (không phân biệt hoa thường)", () => {
  const list = [
    { full_name: "ogsadmin0901-Anna/ogs-os", owner: { login: "ogsadmin0901-Anna" } },
    { full_name: "Arena-Billiard/arena-qms", owner: { login: "Arena-Billiard" } },
    { full_name: "OGSADMIN0901-ANNA/ogs-agent", owner: { login: "OGSADMIN0901-ANNA" } },
  ];
  assert.deepEqual(
    reposOwnedBy(list, "ogsadmin0901-anna").map((r) => r.full_name),
    ["ogsadmin0901-Anna/ogs-os", "OGSADMIN0901-ANNA/ogs-agent"],
  );
  assert.deepEqual(reposOwnedBy(list, "khac"), []);
});
