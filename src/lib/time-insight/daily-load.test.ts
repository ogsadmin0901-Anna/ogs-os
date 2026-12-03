// node:test — chạy: npx tsx --test src/lib/time-insight/daily-load.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { CALENDAR_LIVE_FROM, buildDailyLoad, dayLoad, levelOf, targetFor, trackingStart } from "@/lib/time-insight/daily-load";
import { DEFAULT_WORK_HOURS } from "@/lib/time-insight/work-hours";

// Giờ công ty mặc định: T2–T6 08:00–17:00, T7 08:00–15:00, nghỉ 12:00–13:30 → ngày đủ 7h30, T7 5h30.
const HOURS = DEFAULT_WORK_HOURS;
const h = (hh: number, mm = 0) => hh * 60 + mm;
const day = (d: string, busy: [number, number][], over: { working?: boolean; past?: boolean; isToday?: boolean } = {}) => ({
  day: d,
  working: over.working ?? true,
  past: over.past ?? true,
  isToday: over.isToday ?? false,
  busy: busy.map(([startMin, endMin]) => ({ startMin, endMin })),
});

test("mục tiêu: ngày đủ 5–6h; ngày ngắn (T7 5h30 / 7h30) quy đổi theo tỉ lệ", () => {
  assert.deepEqual(targetFor(450, 450), { minMinutes: 300, maxMinutes: 360 });
  assert.deepEqual(targetFor(330, 450), { minMinutes: 220, maxMinutes: 264 });
  assert.equal(levelOf(h(4, 59)), "low");
  assert.equal(levelOf(h(5)), "ok");
  assert.equal(levelOf(h(6)), "ok");
  assert.equal(levelOf(h(6, 1)), "high");
});

test("dayLoad: ngoài giờ theo khung của ngày (T7 sau 15:00); ngày nghỉ = cả ngày; chỉ ngày làm việc đã qua có mức", () => {
  // T2 26/10: 07–09 + 16–19 = 5h, ngoài giờ 07–08 + 17–19 = 3h.
  const mon = dayLoad(day("2026-10-26", [[h(7), h(9)], [h(16), h(19)]]), HOURS);
  assert.deepEqual([mon.minutes, mon.outsideMinutes, mon.level], [h(5), h(3), "ok"]);
  // T7 31/10: 08–12 + 13:30–16 = 6h30 → ngoài giờ 1h (15–16), trên mục tiêu T7 (~4h24) → làm nhiều.
  const sat = dayLoad(day("2026-10-31", [[h(8), h(12)], [h(13, 30), h(16)]]), HOURS);
  assert.deepEqual([sat.minutes, sat.outsideMinutes, sat.level], [h(6, 30), h(1), "high"]);
  assert.deepEqual(sat.target, { minMinutes: 220, maxMinutes: 264 });
  // T7 làm 4h (08–12) → đủ mục tiêu T7.
  assert.equal(dayLoad(day("2026-10-31", [[h(8), h(12)]]), HOURS).level, "ok");
  // CN 1/11 (ngày nghỉ): mọi giờ là ngoài giờ, không có mức.
  const sun = dayLoad(day("2026-11-01", [[h(9), h(11)]], { working: false }), HOURS);
  assert.deepEqual([sun.outsideMinutes, sun.level, sun.target], [h(2), null, null]);
  assert.equal(dayLoad(day("2026-10-28", [[h(9), h(17)]], { past: false, isToday: true }), HOURS).level, null);
});

test("buildDailyLoad: TB ngày làm việc đã qua, mục tiêu TB, đếm mức, ngoài giờ, ngày nổi bật; bỏ ngày tương lai", () => {
  const r = buildDailyLoad(
    [
      day("2026-10-26", [[h(8), h(12)], [h(13, 30), h(15)]]), // 5h30 ổn
      day("2026-10-27", [[h(8), h(12)], [h(13), h(18)]]), // 9h làm nhiều, 1h ngoài giờ
      day("2026-10-28", [[h(9), h(11)]]), // 2h thiếu
      day("2026-10-31", [[h(8), h(12)]]), // T7 4h ổn
      day("2026-11-01", [[h(9), h(10)]], { working: false }), // CN 1h ngoài giờ
      day("2026-11-02", [[h(9), h(17)]], { past: false, isToday: true }), // hôm nay: không đánh giá
      day("2026-11-03", [[h(9), h(17)]], { past: false }), // tương lai: bỏ
    ],
    "2026-10-01",
    HOURS,
  );
  assert.equal(r.judgedDays, 4);
  assert.equal(r.avgMinutes, Math.round((h(5, 30) + h(9) + h(2) + h(4)) / 4));
  assert.deepEqual(r.avgTarget, { minMinutes: Math.round((300 * 3 + 220) / 4), maxMinutes: Math.round((360 * 3 + 264) / 4) });
  assert.deepEqual([r.lowDays, r.okDays, r.highDays], [1, 2, 1]);
  assert.equal(r.overtimeMinutes, h(1) + h(1));
  assert.equal(r.overtimeDays, 2);
  assert.deepEqual(r.standout.map((d) => d.day), ["2026-10-27", "2026-11-01"]);
  assert.equal(buildDailyLoad([], "2026-10-01", HOURS).avgMinutes, null);
});

test("trackingStart + buildDailyLoad: chỉ tính từ ngày bắt đầu dùng lịch (công ty 26/10, hoặc sự kiện đầu tiên muộn hơn)", () => {
  assert.equal(CALENDAR_LIVE_FROM, "2026-10-26");
  assert.equal(trackingStart(null), null);
  assert.equal(trackingStart("2026-10-01"), "2026-10-26");
  assert.equal(trackingStart("2026-10-27"), "2026-10-27");
  const days = [
    day("2026-10-23", []), // trước khi dùng lịch: không tính (dù 0h)
    day("2026-10-24", [[h(6), h(20)]]), // trước khi dùng lịch: không tính
    day("2026-10-26", [[h(8), h(12)], [h(13, 30), h(15)]]),
    day("2026-10-27", [[h(8), h(12)], [h(13, 30), h(15)]]),
  ];
  const r = buildDailyLoad(days, "2026-10-26", HOURS);
  assert.deepEqual([r.fromDay, r.judgedDays, r.avgMinutes, r.okDays, r.lowDays], ["2026-10-26", 2, h(5, 30), 2, 0]);
  assert.equal(r.overtimeMinutes, 0);
  assert.deepEqual(r.standout, []);
  // Chưa có sự kiện nào → không đánh giá ngày nào.
  assert.equal(buildDailyLoad(days, null, HOURS).judgedDays, 0);
});
