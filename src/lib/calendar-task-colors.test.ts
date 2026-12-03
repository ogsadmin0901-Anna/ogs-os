// node:test — chạy: npx tsx --test src/lib/calendar-task-colors.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultTaskColor, parseTaskColors, taskColorKey, taskMarkerColor } from "@/lib/calendar-task-colors";

test("màu mặc định ổn định theo id và không bao giờ là xám", () => {
  for (const id of ["a", "b", "cm1x9", "wi_123", "zzz"]) {
    assert.equal(defaultTaskColor(id), defaultTaskColor(id));
    assert.notEqual(defaultTaskColor(id), "slate");
  }
});

test("taskColorKey: w: cho việc, s: cho subtask", () => {
  assert.equal(taskColorKey({ kind: "item", id: "x" }), "w:x");
  assert.equal(taskColorKey({ kind: "subtask", id: "y" }), "s:y");
});

test("subtask theo màu việc cha, trừ khi người xem chọn màu riêng cho subtask", () => {
  assert.equal(taskMarkerColor({}, "w1", "s1"), defaultTaskColor("w1"));
  assert.equal(taskMarkerColor({ "w:w1": "rose" }, "w1", "s1"), "rose");
  assert.equal(taskMarkerColor({ "w:w1": "rose", "s:s1": "teal" }, "w1", "s1"), "teal");
  assert.equal(taskMarkerColor({ "s:s1": "teal" }, "w1"), defaultTaskColor("w1"));
});

test("parseTaskColors: bỏ JSON hỏng / khoá lạ / màu lạ, giữ mục mới nhất khi quá giới hạn", () => {
  assert.deepEqual(parseTaskColors(null), {});
  assert.deepEqual(parseTaskColors("không phải json"), {});
  assert.deepEqual(parseTaskColors("[1,2]"), {});
  assert.deepEqual(parseTaskColors(JSON.stringify({ "w:a": "rose", "x:b": "teal", "s:c": "vàng" })), { "w:a": "rose" });
  assert.deepEqual(parseTaskColors(JSON.stringify({ "w:a": "rose", "w:b": "teal", "w:c": "lime" }), 2), { "w:b": "teal", "w:c": "lime" });
});
