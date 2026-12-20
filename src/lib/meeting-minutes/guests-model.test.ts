import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_INTERNAL_DOMAINS, externalGuestEmails, isInternalEmail, parseInternalDomains } from "./guests-model";

test("tên miền nội bộ: mặc định ogs.vn, đọc danh sách cách nhau bằng dấu phẩy", () => {
  assert.deepEqual(parseInternalDomains(undefined), [...DEFAULT_INTERNAL_DOMAINS]);
  assert.deepEqual(parseInternalDomains(""), ["ogs.vn"]);
  assert.deepEqual(parseInternalDomains(" OGS.vn, @arena.vn ,, bad"), ["ogs.vn", "arena.vn"]);
});

test("email nội bộ gồm cả tên miền con", () => {
  const domains = ["ogs.vn"];
  assert.ok(isInternalEmail("an@ogs.vn", domains));
  assert.ok(isInternalEmail("AN@OGS.VN", domains));
  assert.ok(isInternalEmail("an@hn.ogs.vn", domains));
  assert.ok(!isInternalEmail("an@notogs.vn", domains));
  assert.ok(!isInternalEmail("khach@gmail.com", domains));
});

test("khách ngoài: email ngoài tên miền nội bộ, không trùng, bỏ người không có email", () => {
  const emails = ["an@ogs.vn", null, "Khach@Gmail.com", "khach@gmail.com", undefined, "  ", "doitac@arena.vn"];
  assert.deepEqual(externalGuestEmails(emails, ["ogs.vn"]), ["khach@gmail.com", "doitac@arena.vn"]);
  assert.deepEqual(externalGuestEmails(emails, ["ogs.vn", "arena.vn"]), ["khach@gmail.com"]);
  assert.deepEqual(externalGuestEmails(["an@ogs.vn"], ["ogs.vn"]), []);
});
