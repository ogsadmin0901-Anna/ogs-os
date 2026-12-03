import { test } from "node:test";
import assert from "node:assert/strict";
import { isCurrentSprint, parseMine, parseSprintScope, vnToday } from "./sprint-scope";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

test("vnToday: theo giờ Việt Nam (UTC+7)", () => {
  assert.equal(vnToday(new Date("2026-11-03T16:59:00Z")).toISOString(), "2026-11-03T00:00:00.000Z");
  assert.equal(vnToday(new Date("2026-11-03T17:00:00Z")).toISOString(), "2026-11-04T00:00:00.000Z");
});

test("isCurrentSprint: ACTIVE luôn tính, COMPLETED không bao giờ", () => {
  const now = new Date("2026-11-03T03:00:00Z");
  assert.equal(isCurrentSprint({ status: "ACTIVE", startDate: d("2026-10-01"), endDate: d("2026-10-07") }, now), true);
  assert.equal(isCurrentSprint({ status: "COMPLETED", startDate: d("2026-11-02"), endDate: d("2026-11-07") }, now), false);
});

test("isCurrentSprint: PLANNING tính khi hôm nay nằm trong khoảng ngày (kể cả 2 đầu)", () => {
  const sprint = { status: "PLANNING", startDate: d("2026-11-02"), endDate: d("2026-11-07") };
  assert.equal(isCurrentSprint(sprint, new Date("2026-11-03T03:00:00Z")), true);
  assert.equal(isCurrentSprint(sprint, new Date("2026-11-01T18:00:00Z")), true); // 02/11 giờ VN
  assert.equal(isCurrentSprint(sprint, new Date("2026-11-07T16:00:00Z")), true); // 07/11 23:00 giờ VN
  assert.equal(isCurrentSprint(sprint, new Date("2026-11-07T17:00:00Z")), false); // 08/11 giờ VN
  assert.equal(isCurrentSprint({ status: "PLANNING", startDate: null, endDate: null }, new Date()), false);
});

test("parseSprintScope", () => {
  assert.equal(parseSprintScope("current"), true);
  assert.equal(parseSprintScope(" Current "), true);
  assert.equal(parseSprintScope(""), false);
  assert.equal(parseSprintScope(null), false);
});

test("parseMine: danh sách username, bỏ trống / trùng; không gửi → null (không lọc)", () => {
  assert.deepEqual(parseMine("ai-quyen,quyennguyen"), ["ai-quyen", "quyennguyen"]);
  assert.deepEqual(parseMine(" ai-quan , ai-quan,,"), ["ai-quan"]);
  assert.equal(parseMine(""), null);
  assert.equal(parseMine(" , "), null);
  assert.equal(parseMine(null), null);
  assert.equal(parseMine("a,b,c,d,e,f,g")?.length, 5);
});
