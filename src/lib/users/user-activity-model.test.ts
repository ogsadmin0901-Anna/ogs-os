import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activityState,
  contactEmailOf,
  countByActivity,
  lastActiveLabel,
  latestDate,
  matchesActivityFilter,
  nextActivitySort,
  sortByActivity,
  type ActivityRow,
} from "./user-activity-model";

// 2026-12-11 10:00 giờ VN = 03:00 UTC.
const NOW = new Date("2026-12-11T03:00:00.000Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const person = (lastActiveAt: string | null, name = "p"): ActivityRow & { name: string } => ({ isAgent: false, lastActiveAt, name });
const agent = (lastActiveAt: string | null, name = "a"): ActivityRow & { name: string } => ({ isAgent: true, lastActiveAt, name });

test("người: Online trong 5 phút, quá 5 phút Offline, chưa có mốc → Chưa đăng nhập", () => {
  assert.equal(activityState(person(minAgo(0)), NOW), "online");
  assert.equal(activityState(person(minAgo(5)), NOW), "online");
  assert.equal(activityState(person(minAgo(6)), NOW), "offline");
  assert.equal(activityState(person(null), NOW), "never");
  assert.equal(activityState(person("không phải ngày"), NOW), "never");
});

test("agent: Đang chạy nếu có báo trong 15 phút (luật Agent Hub), còn lại Tắt", () => {
  assert.equal(activityState(agent(minAgo(10)), NOW), "running");
  assert.equal(activityState(agent(minAgo(16)), NOW), "stopped");
  assert.equal(activityState(agent(null), NOW), "stopped");
});

test("bộ lọc + số đếm: Online gồm agent đang chạy, Offline gồm agent tắt và người chưa đăng nhập; số đếm khớp số dòng", () => {
  const rows = [person(minAgo(1)), person(minAgo(30)), person(null), agent(minAgo(10)), agent(minAgo(60))];
  const counts = countByActivity(rows, NOW);
  assert.deepEqual(counts, { all: 5, online: 2, offline: 3 });
  const online = rows.filter((r) => matchesActivityFilter(r, "online", NOW));
  const offline = rows.filter((r) => matchesActivityFilter(r, "offline", NOW));
  assert.equal(online.length, counts.online);
  assert.equal(offline.length, counts.offline);
  assert.ok(offline.includes(rows[4]), "agent tắt nằm ở Offline");
  assert.equal(rows.filter((r) => matchesActivityFilter(r, "all", NOW)).length, 5);
});

test("sắp xếp: mới nhất / cũ nhất trước, Chưa đăng nhập luôn ở cuối, không đổi mảng gốc", () => {
  const rows = [person(null, "never1"), person(minAgo(60), "b"), agent(minAgo(1), "a"), person(null, "never2"), person(minAgo(600), "c")];
  assert.deepEqual(sortByActivity(rows, "desc").map((r) => r.name), ["a", "b", "c", "never1", "never2"]);
  assert.deepEqual(sortByActivity(rows, "asc").map((r) => r.name), ["c", "b", "a", "never1", "never2"]);
  assert.deepEqual(sortByActivity(rows, null).map((r) => r.name), rows.map((r) => r.name));
  assert.equal(rows[0].name, "never1");
});

test("bấm tiêu đề cột: không sắp → mới nhất trước → cũ nhất trước → không sắp", () => {
  assert.equal(nextActivitySort(null), "desc");
  assert.equal(nextActivitySort("desc"), "asc");
  assert.equal(nextActivitySort("asc"), null);
});

test("nhãn thời gian: phút / giờ trước (< 24 giờ), Hôm qua, ngày cũ hơn", () => {
  assert.deepEqual(lastActiveLabel(minAgo(0), NOW), { kind: "minutes", value: 1 });
  assert.deepEqual(lastActiveLabel(minAgo(7), NOW), { kind: "minutes", value: 7 });
  assert.deepEqual(lastActiveLabel(minAgo(125), NOW), { kind: "hours", value: 2 });
  // 10/12 lúc 08:00 giờ VN: 26 giờ trước nhưng là hôm qua.
  assert.deepEqual(lastActiveLabel("2026-12-10T01:00:00.000Z", NOW), { kind: "yesterday" });
  // 09/12: cũ hơn hôm qua.
  assert.deepEqual(lastActiveLabel("2026-12-09T10:30:00.000Z", NOW), { kind: "date", sameYear: true });
  assert.deepEqual(lastActiveLabel("2025-12-09T10:30:00.000Z", NOW), { kind: "date", sameYear: false });
  // Giờ máy lệch (mốc ở tương lai) → 1 phút trước.
  assert.deepEqual(lastActiveLabel(new Date(NOW.getTime() + 60_000), NOW), { kind: "minutes", value: 1 });
});

test("latestDate: mốc mới nhất, bỏ null", () => {
  const a = new Date(minAgo(30));
  const b = new Date(minAgo(5));
  assert.equal(latestDate([a, null, b, undefined]), b);
  assert.equal(latestDate([null]), null);
  assert.equal(latestDate([]), null);
});

test("email liên hệ: ưu tiên email ở /profile, không có thì email công việc", () => {
  assert.equal(contactEmailOf("me@x.vn", "work@x.vn"), "me@x.vn");
  assert.equal(contactEmailOf(null, "work@x.vn"), "work@x.vn");
  assert.equal(contactEmailOf("  ", "work@x.vn"), "work@x.vn");
  assert.equal(contactEmailOf(null, null), null);
});
