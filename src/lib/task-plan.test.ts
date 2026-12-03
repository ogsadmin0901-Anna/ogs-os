// node:test — chạy: npx tsx --test src/lib/task-plan.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { planDays, planSlots, splitMinutes } from "@/lib/task-plan";

const at = (slot: { date: string; startMin: number; endMin: number }) => {
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return `${slot.date} ${hm(slot.startMin)}-${hm(slot.endMin)}`;
};

test("splitMinutes: chia đều theo bội 15 phút, dư dồn khung đầu, tối thiểu 15 phút", () => {
  assert.deepEqual(splitMinutes(180, 3), [60, 60, 60]);
  assert.deepEqual(splitMinutes(180, 2), [90, 90]);
  assert.deepEqual(splitMinutes(60, 3), [30, 15, 15]);
  assert.deepEqual(splitMinutes(30, 4), [15, 15, 15, 15]);
});

test("planDays: Start → Due bỏ Chủ nhật; thiếu ngày → dùng đầu còn lại / hôm nay", () => {
  const workDays = [1, 2, 3, 4, 5, 6];
  // 2026-11-07 = T7, 2026-11-08 = CN
  assert.deepEqual(planDays("2026-11-07", "2026-11-09", "2026-11-02", workDays), ["2026-11-07", "2026-11-09"]);
  assert.deepEqual(planDays("", "2026-11-05", "2026-11-02", workDays), ["2026-11-05"]);
  assert.deepEqual(planDays("", "", "2026-11-02", workDays), ["2026-11-02"]);
  assert.deepEqual(planDays("2026-11-08", "2026-11-08", "2026-11-02", workDays), ["2026-11-08"]);
});

test("estimate 3h, 3 khung, Start = Due → 3 khung 1h liên tiếp trong ngày từ 08:00", () => {
  const slots = planSlots({ startDate: "2026-11-03", deadline: "2026-11-03", estimateHours: 3, count: 3, today: "2026-11-02" });
  assert.deepEqual(slots.map(at), ["2026-11-03 08:00-09:00", "2026-11-03 09:00-10:00", "2026-11-03 10:00-11:00"]);
});

test("estimate 3h, 3 khung, 3 ngày → mỗi ngày 1 khung", () => {
  const slots = planSlots({ startDate: "2026-11-03", deadline: "2026-11-05", estimateHours: 3, count: 3, today: "2026-11-02" });
  assert.deepEqual(slots.map(at), ["2026-11-03 08:00-09:00", "2026-11-04 08:00-09:00", "2026-11-05 08:00-09:00"]);
});

test("khung không vừa buổi sáng → sang sau nghỉ trưa 13:30", () => {
  const slots = planSlots({ startDate: "2026-11-03", deadline: "2026-11-03", estimateHours: 6, count: 2, today: "2026-11-02" });
  assert.deepEqual(slots.map(at), ["2026-11-03 08:00-11:00", "2026-11-03 13:30-16:30"]);
});

test("không có estimate → mỗi khung 1h", () => {
  const slots = planSlots({ startDate: "2026-11-03", deadline: "2026-11-03", estimateHours: null, count: 2, today: "2026-11-02" });
  assert.deepEqual(slots.map(at), ["2026-11-03 08:00-09:00", "2026-11-03 09:00-10:00"]);
});
