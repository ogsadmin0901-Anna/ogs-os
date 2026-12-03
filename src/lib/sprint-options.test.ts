// node:test — chạy: node --import tsx --test src/lib/sprint-options.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickableSprints } from "@/lib/sprint-options";

const sprint = (id: string, status: string, startDate: Date | string | null) => ({ id, name: id.toUpperCase(), status, startDate });
const SPRINTS = [
  sprint("old", "COMPLETED", "2026-09-01"),
  sprint("next2", "PLANNING", "2026-12-15"),
  sprint("nodate", "PLANNING", null),
  sprint("now", "ACTIVE", new Date("2026-11-10")),
  sprint("next1", "PLANNING", "2026-11-24"),
  sprint("old2", "COMPLETED", "2026-10-01"),
];
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

test("pickableSprints: bỏ sprint đã hoàn thành, giữ đang chạy + sắp tới, xếp theo ngày bắt đầu (chưa có ngày cuối)", () => {
  assert.deepEqual(ids(pickableSprints(SPRINTS, null)), ["now", "next1", "next2", "nodate"]);
});

test("pickableSprints: việc đang ở sprint đã hoàn thành → vẫn hiện sprint đó (để thấy giá trị đang chọn), đúng vị trí theo ngày", () => {
  assert.deepEqual(ids(pickableSprints(SPRINTS, "old2")), ["old2", "now", "next1", "next2", "nodate"]);
  // Sprint hiện tại chưa hoàn thành / không tồn tại → không thêm gì.
  assert.deepEqual(ids(pickableSprints(SPRINTS, "now")), ["now", "next1", "next2", "nodate"]);
  assert.deepEqual(ids(pickableSprints(SPRINTS, "missing")), ["now", "next1", "next2", "nodate"]);
});

test("pickableSprints: cùng ngày / cùng không có ngày giữ thứ tự gốc; không sửa mảng gốc", () => {
  const list = [sprint("b", "PLANNING", null), sprint("a", "PLANNING", null), sprint("c", "ACTIVE", "2026-11-01"), sprint("d", "PLANNING", "2026-11-01")];
  const before = ids(list);
  assert.deepEqual(ids(pickableSprints(list, undefined)), ["c", "d", "b", "a"]);
  assert.deepEqual(ids(list), before);
});

test("pickableSprints: ngày hỏng coi như chưa có ngày", () => {
  assert.deepEqual(ids(pickableSprints([sprint("x", "PLANNING", "bad"), sprint("y", "PLANNING", "2026-12-01")], null)), ["y", "x"]);
});
