import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dueDateForCode,
  dueInstant,
  holidaySetOf,
  isDoubleSaleDay,
  isDueCode,
  isoWeekKey,
  isWorkingDay,
  nextWorkingDay,
} from "./work-calendar-model";

const HOL = new Set(["2027-01-01", "2027-09-02", "2027-09-03", "2027-02-05"]);

test("ngày làm việc: T7 / CN / lễ nghỉ, ngày sale đôi luôn làm (AC2)", () => {
  assert.equal(isWorkingDay("2027-01-04", HOL), true); // T2
  assert.equal(isWorkingDay("2027-01-09", HOL), false); // T7
  assert.equal(isWorkingDay("2027-01-10", HOL), false); // CN
  assert.equal(isWorkingDay("2027-09-02", HOL), false); // lễ
  // 11/11/2028 là T7 nhưng là ngày sale đôi → vẫn làm.
  assert.equal(isDoubleSaleDay("2028-11-11"), true);
  assert.equal(isWorkingDay("2028-11-11", HOL), true);
  // 1/1 là ngày lễ nhưng cũng là sale đôi → làm (theo hằng số DOUBLE_SALE_DAYS).
  assert.equal(isWorkingDay("2027-01-01", HOL), true);
  assert.equal(isDoubleSaleDay("2027-11-12"), false);
});

test("ngày làm việc kế tiếp bỏ qua cuối tuần + lễ", () => {
  assert.equal(nextWorkingDay("2027-09-02", HOL), "2027-09-06"); // T5 lễ, T6 lễ, T7, CN → T2
  assert.equal(nextWorkingDay("2027-01-04", HOL), "2027-01-04");
});

test("tuần ISO", () => {
  assert.equal(isoWeekKey("2026-12-23"), "2026-W52");
  assert.equal(isoWeekKey("2027-01-01"), "2026-W53");
  assert.equal(isoWeekKey("2027-01-04"), "2027-W01");
  assert.equal(isoWeekKey("2024-12-30"), "2025-W01");
});

test("hạn theo mã: D, FRI, M5 (dời nếu nghỉ), D±n (AC9)", () => {
  assert.equal(dueDateForCode("D", 0, "2027-03-10", HOL), "2027-03-10");
  assert.equal(dueDateForCode("FRI", 0, "2027-03-08", HOL), "2027-03-12"); // T2 → T6 cùng tuần
  assert.equal(dueDateForCode("FRI", 0, "2027-03-14", HOL), "2027-03-12"); // CN → T6 cùng tuần (T2–CN)
  assert.equal(dueDateForCode("M5", 0, "2027-12-01", HOL), "2027-12-06"); // 5/12/2027 là CN → T2 6/12
  assert.equal(dueDateForCode("M5", 0, "2027-06-01", HOL), "2027-06-06"); // 5/6 là T7 → 6/6 CN nhưng là ngày sale đôi (vẫn làm)
  assert.equal(dueDateForCode("M5", 0, "2027-01-20", HOL), "2027-01-05");
  assert.equal(dueDateForCode("D-n", 3, "2027-03-10", HOL), "2027-03-07");
  assert.equal(dueDateForCode("D+n", 2, "2027-03-10", HOL), "2027-03-12");
  assert.equal(dueDateForCode(null, 4, "2027-03-10", HOL), "2027-03-14");
});

test("OGS-427 — hạn M25: ngày 25 của tháng chứa ngày gốc, trùng ngày nghỉ thì dời như M5", () => {
  assert.ok(isDueCode("M25"));
  assert.equal(dueDateForCode("M25", 0, "2027-03-01", HOL), "2027-03-25"); // T5
  assert.equal(dueDateForCode("M25", 0, "2027-04-01", HOL), "2027-04-26"); // 25/4 là CN → T2 26/4
  assert.equal(dueDateForCode("M25", 0, "2027-09-01", HOL), "2027-09-27"); // 25/9 là T7 → T2 27/9
  assert.equal(dueDateForCode("M25", 0, "2027-03-01", new Set(["2027-03-25"])), "2027-03-26"); // lễ → ngày làm việc kế tiếp
  assert.equal(dueDateForCode("M25", 0, "2027-01-28", HOL), "2027-01-25"); // cùng tháng với ngày gốc
});

test("giờ hạn: mặc định 17:00 giờ VN", () => {
  assert.equal(dueInstant("2027-03-10", null).toISOString(), "2027-03-10T10:00:00.000Z");
  assert.equal(dueInstant("2027-03-10", "09:30").toISOString(), "2027-03-10T02:30:00.000Z");
});

test("holidaySetOf đọc ngày kiểu Date (@db.Date) và chuỗi", () => {
  const set = holidaySetOf([{ date: new Date("2027-04-30T00:00:00Z") }, { date: "2027-05-01" }]);
  assert.deepEqual([...set].sort(), ["2027-04-30", "2027-05-01"]);
});
