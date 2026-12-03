// node:test — chạy: npx tsx --test src/lib/work-schedule.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_WORK_SCHEDULE, dayEndOf, parseDayEnds, workScheduleFrom } from "@/lib/work-schedule";

test("mặc định = giờ công ty: T2–T7, 08:00–17:00, T7 tan 15:00, nghỉ trưa 12:00–13:30", () => {
  assert.deepEqual(workScheduleFrom(null), DEFAULT_WORK_SCHEDULE);
  assert.equal(dayEndOf(DEFAULT_WORK_SCHEDULE, 1), "17:00");
  assert.equal(dayEndOf(DEFAULT_WORK_SCHEDULE, 6), "15:00");
});

test("workScheduleFrom: đọc cấu hình; phần sai → mặc định; giờ tan theo thứ không hợp lệ bị bỏ", () => {
  const s = workScheduleFrom({ workDays: "1,2,3", workStart: "08:30", endTime: "17:30", lunchStart: "12:00", lunchEnd: "13:00", dayEnds: { 3: "16:00", 9: "10:00", 2: "8h", 1: "17:30" } });
  assert.deepEqual(s, { workDays: [1, 2, 3], start: "08:30", end: "17:30", lunchStart: "12:00", lunchEnd: "13:00", dayEnds: { 3: "16:00" } });
  // Tan trước bắt đầu / nghỉ trưa ngược / thiếu thứ → mặc định từng phần.
  const bad = workScheduleFrom({ workDays: "", workStart: "18:00", endTime: "17:00", lunchStart: "13:30", lunchEnd: "12:00", dayEnds: { 6: "07:00" } });
  assert.deepEqual(bad.workDays, DEFAULT_WORK_SCHEDULE.workDays);
  assert.equal(bad.end, "17:00");
  assert.deepEqual([bad.lunchStart, bad.lunchEnd], ["12:00", "13:30"]);
  assert.deepEqual(bad.dayEnds, {});
});

test("parseDayEnds: chỉ object có khoá 0–6 + giờ HH:MM", () => {
  assert.deepEqual(parseDayEnds({ 6: "15:00", "0": "12:00" }), { 0: "12:00", 6: "15:00" });
  assert.deepEqual(parseDayEnds(["15:00"]), {});
  assert.deepEqual(parseDayEnds(null), {});
  assert.deepEqual(parseDayEnds("x"), {});
});
