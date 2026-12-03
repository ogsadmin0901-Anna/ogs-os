// node:test — chạy: npx tsx --test src/lib/system-users.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SYSTEM_USERNAMES,
  chatPeopleWhere,
  humanOrSelfWhere,
  humanUserWhere,
  isSystemUsername,
  systemUserWhere,
  withCurrentPerson,
  withoutPeople,
} from "@/lib/system-users";

const person = (id: string) => ({ id, name: id.toUpperCase() });

test("tài khoản admin mặc định là tài khoản hệ thống (không phân biệt hoa thường)", () => {
  assert.ok(SYSTEM_USERNAMES.includes("admin"));
  assert.equal(isSystemUsername("admin"), true);
  assert.equal(isSystemUsername("Admin"), true);
  assert.equal(isSystemUsername("thang"), false);
  assert.equal(isSystemUsername(null), false);
  assert.equal(isSystemUsername(""), false);
});

test("điều kiện Prisma: nhân viên thật = bỏ admin + bot (role SYSTEM); tài khoản hệ thống = admin hoặc bot; chat giữ bot", () => {
  const human = { username: { notIn: [...SYSTEM_USERNAMES] }, role: { not: "SYSTEM" } };
  assert.deepEqual(humanUserWhere(), human);
  assert.deepEqual(systemUserWhere(), { OR: [{ username: { in: [...SYSTEM_USERNAMES] } }, { role: "SYSTEM" }] });
  assert.deepEqual(humanOrSelfWhere("u1"), { OR: [human, { id: "u1" }] });
  assert.deepEqual(chatPeopleWhere(), { username: { notIn: [...SYSTEM_USERNAMES] } });
});

test("withoutPeople bỏ id bị loại, giữ thứ tự và không sửa mảng gốc", () => {
  const people = [person("a"), person("sys"), person("b")];
  const result = withoutPeople(people, new Set(["sys"]));
  assert.deepEqual(result.map((p) => p.id), ["a", "b"]);
  assert.equal(people.length, 3);
});

test("withoutPeople không có id loại → bản sao nguyên danh sách", () => {
  const people = [person("a")];
  const result = withoutPeople(people, new Set());
  assert.deepEqual(result, people);
  assert.notEqual(result, people);
});

test("withCurrentPerson thêm người đang chọn nếu chưa có (ô chọn vẫn hiện giá trị hiện tại)", () => {
  const people = [person("a"), person("b")];
  assert.deepEqual(withCurrentPerson(people, person("sys")).map((p) => p.id), ["a", "b", "sys"]);
  assert.deepEqual(withCurrentPerson(people, person("a")).map((p) => p.id), ["a", "b"]);
  assert.deepEqual(withCurrentPerson(people, null).map((p) => p.id), ["a", "b"]);
  assert.equal(people.length, 2);
});
