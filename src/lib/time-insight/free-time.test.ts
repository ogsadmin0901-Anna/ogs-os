// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/time-insight/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { vnInstant } from "@/lib/calendar-time";
import { buildFreeTime, freeSlots, mergeIntervals, subtractIntervals } from "@/lib/time-insight/free-time";
import { monthRange, monthWeeks, splitByDay } from "@/lib/time-insight/month";
import { DEFAULT_WORK_HOURS, dayCapacity, formatWorkHours, fullDayCapacity, officeOn, sessionsOn, workHoursFromConfig, type WorkHours } from "@/lib/time-insight/work-hours";

const h = (hh: number, mm = 0) => hh * 60 + mm;

// Ca làm riêng cho test thuật toán (T2–T6 08:30–12:00 · 13:30–17:30) — độc lập với giờ làm thật.
const SESSIONS = [
  { startMin: h(8, 30), endMin: h(12) },
  { startMin: h(13, 30), endMin: h(17, 30) },
];
const HOURS: WorkHours = {
  workDays: [1, 2, 3, 4, 5],
  byDay: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, SESSIONS])),
  officeByDay: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, { startMin: h(8, 30), endMin: h(17, 30) }])),
  lunch: { startMin: h(12), endMin: h(13, 30) },
  source: "default",
};

test("mergeIntervals: gộp khối chồng + chạm nhau, bỏ khoảng rỗng, không phụ thuộc thứ tự", () => {
  const merged = mergeIntervals([
    { startMin: h(10), endMin: h(11) },
    { startMin: h(9), endMin: h(10, 30) },
    { startMin: h(11), endMin: h(11, 30) },
    { startMin: h(14), endMin: h(14) },
    { startMin: h(15), endMin: h(16) },
  ]);
  assert.deepEqual(merged, [
    { startMin: h(9), endMin: h(11, 30) },
    { startMin: h(15), endMin: h(16) },
  ]);
});

test("subtractIntervals: phần ca làm không bị sự kiện phủ", () => {
  const free = subtractIntervals([{ startMin: h(8, 30), endMin: h(12) }], [{ startMin: h(9), endMin: h(10) }, { startMin: h(11, 45), endMin: h(13) }]);
  assert.deepEqual(free, [
    { startMin: h(8, 30), endMin: h(9) },
    { startMin: h(10), endMin: h(11, 45) },
  ]);
});

test("freeSlots: khối chồng nhau được gộp, khoảng < 30 phút bị bỏ", () => {
  const slots = freeSlots(SESSIONS, [
    { startMin: h(8, 45), endMin: h(10) },
    { startMin: h(9, 30), endMin: h(11) },
    { startMin: h(11, 20), endMin: h(12) },
    { startMin: h(13, 30), endMin: h(17) },
  ]);
  // 08:30–08:45 (15') và 11:00–11:20 (20') quá ngắn; 17:00–17:30 vừa 30' → giữ.
  assert.deepEqual(slots, [{ startMin: h(17), endMin: h(17, 30) }]);
});

test("splitByDay: khối qua nửa đêm tách 2 ngày; cắt theo tháng", () => {
  const start = vnInstant("2026-10-31", h(23));
  const end = vnInstant("2026-11-01", h(1, 30));
  assert.deepEqual(splitByDay(start, end), [
    { day: "2026-10-31", startMin: h(23), endMin: 1440 },
    { day: "2026-11-01", startMin: 0, endMin: h(1, 30) },
  ]);
  const oct = monthRange("2026-10");
  assert.deepEqual(splitByDay(start, end, oct), [{ day: "2026-10-31", startMin: h(23), endMin: 1440 }]);
  assert.deepEqual(splitByDay(end, start), []);
});

test("monthWeeks: tuần ISO cắt theo tháng", () => {
  const weeks = monthWeeks("2026-10");
  assert.equal(weeks[0].from, "2026-10-01");
  assert.equal(weeks[0].to, "2026-10-04");
  assert.equal(weeks[weeks.length - 1].from, "2026-10-26");
  assert.equal(weeks[weeks.length - 1].to, "2026-10-31");
  assert.equal(weeks.length, 5);
});

test("buildFreeTime: ngày làm việc, ngày nghỉ, hôm nay chia đã qua / còn lại, tổng theo tuần", () => {
  // Tuần 2026-10-26 (T2) → 2026-11-01 (CN); hôm nay T3 27/10 lúc 10:00.
  const days = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-31", "2026-11-01"];
  const weeks = [{ key: "2026-W44", number: 44, from: "2026-10-26", to: "2026-11-01" }];
  const free = buildFreeTime({
    days,
    weeks,
    busy: [
      { day: "2026-10-27", startMin: h(9), endMin: h(11) },
      { day: "2026-10-27", startMin: h(10), endMin: h(12) },
      // Khối qua nửa đêm (đã tách) — phần sáng sớm ngoài giờ làm không ảnh hưởng.
      { day: "2026-10-28", startMin: 0, endMin: h(1) },
      { day: "2026-10-28", startMin: h(14), endMin: h(15) },
    ],
    hours: HOURS,
    today: "2026-10-27",
    nowMinute: h(10),
  });
  const capacity = dayCapacity(HOURS, "2026-10-26");
  assert.equal(capacity, 450);
  const [mon, tue, wed, sat, sun] = free.days;
  assert.equal(mon.past, true);
  assert.equal(mon.freeMinutes, 450);
  assert.ok(mon.slots.every((s) => s.past));
  assert.deepEqual(
    tue.slots.map((s) => [s.startMin, s.endMin, s.past]),
    [
      [h(8, 30), h(9), true],
      [h(13, 30), h(17, 30), false],
    ],
  );
  assert.equal(tue.busyMinutes, h(3));
  assert.equal(wed.busyMinutes, 60);
  assert.equal(wed.freeMinutes, 390);
  assert.equal(sat.working, false);
  assert.equal(sun.capacityMinutes, 0);
  assert.equal(free.capacityMinutes, 450 * 3);
  assert.equal(free.freeMinutes, 450 + 270 + 390);
  // Còn lại: hôm nay chỉ 13:30–17:30 (240) + T4 390.
  assert.equal(free.remainingFreeMinutes, 240 + 390);
  // Giờ làm còn lại hôm nay từ 10:00: 10:00–12:00 + 13:30–17:30 = 360; + T4 450.
  assert.equal(free.remainingCapacityMinutes, 360 + 450);
  assert.deepEqual(free.byWeek, [{ weekKey: "2026-W44", capacityMinutes: 1350, freeMinutes: 1110, remainingFreeMinutes: 630 }]);
});

test("buildFreeTime: ngày đã qua trước khi dùng lịch không tính giờ làm / trống; tổng giờ đã qua + có lịch", () => {
  // Hôm nay T4 28/10 10:00; dùng lịch từ T3 27/10 → T2 26/10 (đã qua, chưa dùng) không tính.
  const days = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29"];
  const weeks = [{ key: "2026-W44", number: 44, from: "2026-10-26", to: "2026-11-01" }];
  const input = {
    days,
    weeks,
    busy: [
      { day: "2026-10-26", startMin: h(9), endMin: h(10) },
      { day: "2026-10-27", startMin: h(9), endMin: h(12) },
    ],
    hours: HOURS,
    today: "2026-10-28",
    nowMinute: h(10),
  };
  const free = buildFreeTime({ ...input, trackedFrom: "2026-10-27" });
  const [mon, tue, wed, thu] = free.days;
  assert.deepEqual([mon.untracked, mon.capacityMinutes, mon.freeMinutes, mon.busyMinutes], [true, 0, 0, 0]);
  assert.deepEqual([tue.untracked, wed.untracked, thu.untracked], [false, false, false]);
  assert.equal(free.capacityMinutes, 450 * 3);
  assert.equal(free.pastCapacityMinutes, 450);
  assert.equal(free.pastBusyMinutes, h(3)); // 09:00–12:00 nằm trọn trong ca sáng; T2 (chưa dùng lịch) không tính
  // Chưa có sự kiện nào (null): ngày đã qua không tính, hôm nay + tương lai vẫn tính (để xếp lịch).
  const none = buildFreeTime({ ...input, busy: [], trackedFrom: null });
  assert.deepEqual(none.days.map((d) => d.untracked), [true, true, false, false]);
  assert.equal(none.pastCapacityMinutes, 0);
  // Không truyền trackedFrom (dùng ngoài tab) → như cũ.
  assert.equal(buildFreeTime(input).days.some((d) => d.untracked), false);
});

test("workHoursFromConfig: giờ làm công ty theo thứ (T7 tan 15:00), trừ nghỉ trưa; chưa cấu hình → mặc định", () => {
  const hours = workHoursFromConfig({ workDays: "1,2,3,4,5,6", workStart: "08:00", endTime: "17:00", lunchStart: "12:00", lunchEnd: "13:30", dayEnds: { 6: "15:00" } });
  assert.equal(hours.source, "config");
  // T2 26/10/2026 · T7 31/10/2026 · CN 1/11/2026
  assert.deepEqual(sessionsOn(hours, "2026-10-26"), [
    { startMin: h(8), endMin: h(12) },
    { startMin: h(13, 30), endMin: h(17) },
  ]);
  assert.deepEqual(sessionsOn(hours, "2026-10-31"), [
    { startMin: h(8), endMin: h(12) },
    { startMin: h(13, 30), endMin: h(15) },
  ]);
  assert.deepEqual(sessionsOn(hours, "2026-11-01"), []);
  assert.equal(dayCapacity(hours, "2026-10-26"), 450);
  assert.equal(dayCapacity(hours, "2026-10-31"), 330);
  assert.equal(fullDayCapacity(hours), 450);
  assert.deepEqual(officeOn(hours, "2026-10-31"), { startMin: h(8), endMin: h(15) });
  assert.equal(officeOn(hours, "2026-11-01"), null);
  assert.equal(formatWorkHours(hours), "T2–T6 08:00–17:00 · T7 08:00–15:00 · nghỉ trưa 12:00–13:30");
  assert.equal(workHoursFromConfig(null), DEFAULT_WORK_HOURS);
  assert.equal(formatWorkHours(DEFAULT_WORK_HOURS), "T2–T6 08:00–17:00 · T7 08:00–15:00 · nghỉ trưa 12:00–13:30");
});
