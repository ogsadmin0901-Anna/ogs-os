// node:test — chạy: npx tsx --test src/lib/work-item-deadline-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueTimeOf, duePatchOf, dueValueOf, sameDue, withDueTime } from "./work-item-deadline-model";
import { deadlineWrite, effectiveDeadline } from "./crm/customer-work-model";

const vn = (s: string) => new Date(`${s}+07:00`);
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

test("dueValueOf: có giờ → ngày + giờ GMT+7 (AC5: 14:00)", () => {
  assert.deepEqual(dueValueOf({ deadline: day("2026-12-12"), deadlineAt: vn("2026-12-12T14:00:00") }), { date: "2026-12-12", time: "14:00" });
  assert.deepEqual(dueValueOf({ deadlineAt: vn("2026-12-12T14:00:00").toISOString() }), { date: "2026-12-12", time: "14:00" });
  // 00:30 GMT+7 là ngày 13 (UTC còn ngày 12).
  assert.deepEqual(dueValueOf({ deadlineAt: vn("2026-12-13T00:30:00") }), { date: "2026-12-13", time: "00:30" });
});

test("dueValueOf: chỉ ngày → giờ trống; không hạn → trống", () => {
  assert.deepEqual(dueValueOf({ deadline: day("2026-12-12") }), { date: "2026-12-12", time: "" });
  assert.deepEqual(dueValueOf({ deadline: "2026-12-12T00:00:00.000Z", deadlineAt: null }), { date: "2026-12-12", time: "" });
  assert.deepEqual(dueValueOf({ deadline: "2026-12-12" }), { date: "2026-12-12", time: "" });
  assert.deepEqual(dueValueOf({}), { date: "", time: "" });
});

test("duePatchOf: đủ ngày giờ / chỉ ngày / xoá / sai dạng", () => {
  assert.deepEqual(duePatchOf({ date: "2026-12-12", time: "14:00" }), { deadline: "2026-12-12", deadlineAt: "2026-12-12T14:00:00+07:00" });
  assert.deepEqual(duePatchOf({ date: "2026-12-12", time: "" }), { deadline: "2026-12-12", deadlineAt: null });
  assert.deepEqual(duePatchOf({ date: "", time: "14:00" }), { deadline: null, deadlineAt: null });
  assert.equal(duePatchOf({ date: "2026-12-12", time: "25:00" }), undefined);
  assert.equal(duePatchOf({ date: "12/12/2026", time: "" }), undefined);
});

test("AC6: xoá giờ → server giữ ngày, bỏ giờ → hạn 23:59", () => {
  const patch = duePatchOf({ date: "2026-12-12", time: "" })!;
  const write = deadlineWrite({ deadlineAt: vn("2026-12-12T14:00:00") }, { deadline: day(patch.deadline!), deadlineAt: patch.deadlineAt as null });
  assert.deepEqual(write, { deadline: day("2026-12-12"), deadlineAt: null });
  assert.equal(effectiveDeadline(write)?.getTime(), vn("2026-12-12T23:59:00").getTime());
});

test("AC5: lưu 14:00 → server ghi ngày giờ đúng, đọc lại hiện 14:00", () => {
  const patch = duePatchOf({ date: "2026-12-12", time: "14:00" })!;
  const write = deadlineWrite(null, { deadline: day(patch.deadline!), deadlineAt: new Date(patch.deadlineAt!) });
  assert.deepEqual(write, { deadlineAt: vn("2026-12-12T14:00:00"), deadline: day("2026-12-12") });
  assert.equal(dueTimeOf(write.deadlineAt), "14:00");
  assert.deepEqual(dueValueOf(write), { date: "2026-12-12", time: "14:00" });
});

test("dueTimeOf / withDueTime / sameDue", () => {
  assert.equal(dueTimeOf(null), null);
  assert.equal(dueTimeOf(vn("2026-12-12T09:05:00")), "09:05");
  assert.equal(withDueTime("12/12", "14:00"), "12/12 14:00");
  assert.equal(withDueTime("12/12", null), "12/12");
  assert.equal(sameDue({ date: "2026-12-12", time: "" }, { date: "2026-12-12", time: "" }), true);
  assert.equal(sameDue({ date: "2026-12-12", time: "" }, { date: "2026-12-12", time: "14:00" }), false);
});
