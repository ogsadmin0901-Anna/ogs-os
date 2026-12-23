import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "@/lib/calendar-time";
import {
  RECURRENCE_MSG,
  copyDates,
  dedupeKey,
  dedupeSourceOf,
  originPeriodKey,
  recurrenceExhausted,
  normalizeRecurrence,
  occurrenceOn,
  periodKeyFor,
  recurrenceCode,
  recurrenceEnded,
  remindAtFor,
  remindReference,
  type RecurrenceRule,
} from "./recurrence-model";

const NO_HOL = new Set<string>();
const HOL = new Set(["2027-09-02", "2027-09-03"]);

function rule(input: Parameters<typeof normalizeRecurrence>[0], start = "2027-03-01"): RecurrenceRule {
  const r = normalizeRecurrence(input, start);
  assert.ok(r.ok && r.rule, "quy tắc hợp lệ");
  return r.rule;
}

test("chuẩn hoá: Không lặp lại → null; Hằng tuần mặc định T2, bỏ trùng; lỗi rõ câu", () => {
  assert.deepEqual(normalizeRecurrence({ kind: "none" }, "2027-03-01"), { ok: true, rule: null });
  assert.deepEqual(rule({ kind: "weekly" }).weekdays, [1]);
  assert.deepEqual(rule({ kind: "weekly", weekdays: [5, 1, 5] }).weekdays, [1, 5]);
  assert.deepEqual(normalizeRecurrence({ kind: "weekly", weekdays: [] }, "2027-03-01"), { ok: false, error: RECURRENCE_MSG.weekdaysRequired });
  assert.equal(rule({ kind: "monthly" }, "2027-03-30").monthDay, "last");
  assert.equal(rule({ kind: "monthly" }, "2027-03-12").monthDay, "12");
  assert.deepEqual(normalizeRecurrence({ kind: "monthly", monthDay: "30" }, "2027-03-01"), { ok: false, error: RECURRENCE_MSG.monthDayInvalid });
  assert.deepEqual(normalizeRecurrence({ kind: "custom", customEvery: 0, customUnit: "day" }, "2027-03-01"), { ok: false, error: RECURRENCE_MSG.customInvalid });
  assert.deepEqual(normalizeRecurrence({ kind: "daily", endKind: "until", endDate: "2027-02-01" }, "2027-03-01"), {
    ok: false,
    error: RECURRENCE_MSG.endDateBeforeStart,
  });
  assert.deepEqual(normalizeRecurrence({ kind: "daily", endKind: "count", endCount: 0 }, "2027-03-01"), { ok: false, error: RECURRENCE_MSG.endCountInvalid });
});

test("khoá chống trùng Nhãn|Sàn|Mã mẫu|Kỳ, ô trống ghi -", () => {
  assert.equal(dedupeKey({ brandId: "b1", platform: "shopee", code: "ECOM_OPS.daily", period: "2027-03-01" }), "b1|shopee|ECOM_OPS.daily|2027-03-01");
  assert.equal(dedupeKey({ brandId: null, platform: null, code: recurrenceCode("w1"), period: "2027-W10" }), "-|-|R:w1|2027-W10");
});

test("Hằng ngày: không sinh T7 / CN / lễ, trừ ngày sale đôi; không sinh trước ngày bắt đầu", () => {
  const r = rule({ kind: "daily" });
  assert.deepEqual(occurrenceOn(r, "2027-03-02", "2027-03-01", NO_HOL), { periodKey: "2027-03-02", day: "2027-03-02" });
  assert.equal(occurrenceOn(r, "2027-03-06", "2027-03-01", NO_HOL), null); // T7
  assert.equal(occurrenceOn(r, "2027-09-02", "2027-03-01", HOL), null);
  assert.equal(occurrenceOn(r, "2028-11-11", "2027-03-01", NO_HOL)?.periodKey, "2028-11-11"); // T7 sale đôi
  assert.equal(occurrenceOn(r, "2027-02-26", "2027-03-01", NO_HOL), null);
});

test("Hằng tuần T2 + T6, sau 3 lần: đúng 3 việc vào các ngày đó (AC7)", () => {
  const r = rule({ kind: "weekly", weekdays: [1, 5], endKind: "count", endCount: 3 });
  const anchor = "2027-03-01"; // T2 — việc gốc là lần 1
  let count = 1;
  const keys = new Set([periodKeyFor(r, anchor)]);
  const days: string[] = [anchor];
  for (let i = 1; i < 30; i++) {
    const day = addDays(anchor, i);
    const occ = occurrenceOn(r, day, anchor, NO_HOL);
    if (!occ || keys.has(occ.periodKey)) continue;
    if (recurrenceEnded(r, { day: occ.day, generatedCount: count })) break;
    keys.add(occ.periodKey);
    days.push(occ.day);
    count++;
  }
  assert.deepEqual(days, ["2027-03-01", "2027-03-05", "2027-03-08"]);
  assert.deepEqual([...keys], ["2027-W09-1", "2027-W09-5", "2027-W10-1"]);
});

test("Hằng tuần 1 thứ: kỳ là tuần ISO; lễ không sinh", () => {
  const r = rule({ kind: "weekly", weekdays: [4] });
  assert.deepEqual(occurrenceOn(r, "2027-09-09", "2027-03-01", HOL), { periodKey: "2027-W36", day: "2027-09-09" });
  assert.equal(occurrenceOn(r, "2027-09-02", "2027-03-01", HOL), null);
});

test("Hằng tháng ngày 1 trùng ngày nghỉ → sinh ngày làm việc kế tiếp, kỳ vẫn tháng đó (AC5)", () => {
  const r = rule({ kind: "monthly", monthDay: "1" });
  // 1/5/2027 là T7 → T2 3/5.
  assert.equal(occurrenceOn(r, "2027-05-01", "2027-03-01", NO_HOL), null);
  assert.deepEqual(occurrenceOn(r, "2027-05-03", "2027-03-01", NO_HOL), { periodKey: "2027-05", day: "2027-05-03" });
  // Mở OS muộn trong tháng vẫn là kỳ hiện tại (không phải bù).
  assert.equal(occurrenceOn(r, "2027-05-20", "2027-03-01", NO_HOL)?.periodKey, "2027-05");
  // Ngày cuối tháng rơi vào CN → dời sang tháng sau nhưng kỳ vẫn tháng cũ.
  const last = rule({ kind: "monthly", monthDay: "last" });
  assert.deepEqual(occurrenceOn(last, "2027-11-01", "2027-03-01", NO_HOL), { periodKey: "2027-10", day: "2027-11-01" });
});

test("Hằng quý / Hằng năm / Tùy chỉnh", () => {
  const q = rule({ kind: "quarterly" }, "2027-02-10");
  assert.equal(occurrenceOn(q, "2027-05-10", "2027-02-10", NO_HOL)?.periodKey, "2027-Q2");
  assert.equal(occurrenceOn(q, "2027-04-20", "2027-02-10", NO_HOL), null);
  const y = rule({ kind: "yearly" }, "2027-03-15");
  assert.equal(occurrenceOn(y, "2028-03-15", "2027-03-15", NO_HOL)?.periodKey, "2028");
  const c = rule({ kind: "custom", customEvery: 2, customUnit: "week" }, "2027-03-01");
  assert.equal(occurrenceOn(c, "2027-03-15", "2027-03-01", NO_HOL)?.periodKey, "2027-03-15");
  assert.equal(occurrenceOn(c, "2027-03-08", "2027-03-01", NO_HOL), null);
  const cm = rule({ kind: "custom", customEvery: 3, customUnit: "month" }, "2027-01-15");
  assert.equal(occurrenceOn(cm, "2027-04-15", "2027-01-15", NO_HOL)?.periodKey, "2027-04-15");
  assert.equal(occurrenceOn(cm, "2027-03-15", "2027-01-15", NO_HOL), null);
});

test("kết thúc: Đến ngày / Sau số lần", () => {
  assert.equal(recurrenceEnded({ endKind: "until", endDate: "2027-03-10", endCount: null }, { day: "2027-03-11", generatedCount: 1 }), true);
  assert.equal(recurrenceEnded({ endKind: "until", endDate: "2027-03-10", endCount: null }, { day: "2027-03-10", generatedCount: 9 }), false);
  assert.equal(recurrenceEnded({ endKind: "count", endDate: null, endCount: 3 }, { day: "2027-03-10", generatedCount: 3 }), true);
  assert.equal(recurrenceEnded({ endKind: "never", endDate: null, endCount: null }, { day: "2099-01-01", generatedCount: 999 }), false);
});

test("Nhắc trước: hạn − khoảng; chỉ có ngày hạn → tính từ 17:00", () => {
  const due = remindReference({ deadline: "2027-03-10" });
  assert.equal(due?.toISOString(), "2027-03-10T10:00:00.000Z");
  assert.equal(remindAtFor(due, "1h")?.toISOString(), "2027-03-10T09:00:00.000Z");
  assert.equal(remindAtFor(due, "1d")?.toISOString(), "2027-03-09T10:00:00.000Z");
  assert.equal(remindAtFor(due, "none"), null);
  assert.equal(remindAtFor(null, "15m"), null);
});

test("chép ngày: giữ khoảng hạn − ngày bắt đầu và giờ hạn", () => {
  assert.deepEqual(copyDates({ anchor: "2027-03-01", deadline: "2027-03-03", deadlineAt: null }, "2027-03-08"), {
    startDate: "2027-03-08",
    deadline: "2027-03-10",
    deadlineAt: null,
  });
  const c = copyDates({ anchor: "2027-03-01", deadline: "2027-03-01", deadlineAt: new Date("2027-03-01T08:30:00Z") }, "2027-03-05");
  assert.equal(c.deadline, "2027-03-05");
  assert.equal(c.deadlineAt?.toISOString(), "2027-03-05T08:30:00.000Z");
  assert.deepEqual(copyDates({ anchor: "2027-03-01", deadline: null, deadlineAt: null }, "2027-03-05"), { startDate: "2027-03-05", deadline: null, deadlineAt: null });
});

test("việc gốc chỉ tính 1 lần khi trùng 1 lần sinh (AC7: T2 + T6, sau 3 lần, tạo thứ Tư → đủ 3 việc vào T2 / T6)", () => {
  const r = rule({ kind: "weekly", weekdays: [1, 5], endKind: "count", endCount: 3 });
  // 2027-03-03 là thứ Tư → không tính.
  assert.equal(originPeriodKey(r, "2027-03-03", NO_HOL), null);
  const simulate = (anchor: string, startCount: number, lastKey: string | null) => {
    let count = startCount;
    let last = lastKey;
    const days: string[] = [];
    for (let i = 0; i < 30; i++) {
      const day = addDays(anchor, i);
      const occ = occurrenceOn(r, day, anchor, NO_HOL);
      if (!occ || occ.periodKey === last || recurrenceEnded(r, { day: occ.day, generatedCount: count })) continue;
      days.push(day);
      count++;
      last = occ.periodKey;
    }
    return days;
  };
  assert.deepEqual(simulate("2027-03-03", 0, null), ["2027-03-05", "2027-03-08", "2027-03-12"]);
  // Tạo vào thứ Hai (trùng T2) → việc gốc là lần 1, sinh thêm 2.
  const own = originPeriodKey(r, "2027-03-01", NO_HOL);
  assert.equal(own, periodKeyFor(r, "2027-03-01"));
  assert.deepEqual(simulate("2027-03-01", 1, own), ["2027-03-05", "2027-03-08"]);
});

test("việc gốc ngày nghỉ: Hằng tháng dời sang ngày làm việc cùng kỳ → vẫn tính kỳ đó; Hằng ngày → không tính", () => {
  // 2027-03-06 là thứ Bảy.
  assert.equal(originPeriodKey(rule({ kind: "monthly", monthDay: "6" }), "2027-03-06", NO_HOL), "2027-03");
  assert.equal(originPeriodKey(rule({ kind: "daily" }), "2027-03-06", NO_HOL), null);
  assert.equal(originPeriodKey(rule({ kind: "daily" }), "2027-03-08", NO_HOL), "2027-03-08");
  // Hằng tháng ngày 20, tạo ngày 5 → chưa tới lần sinh của tháng → không tính (ngày 20 vẫn sinh).
  assert.equal(originPeriodKey(rule({ kind: "monthly", monthDay: "20" }), "2027-04-05", NO_HOL), null);
});

test("hết lặp: Đến ngày đã qua / đủ số lần → lọc khỏi lần quét", () => {
  const until = rule({ kind: "daily", endKind: "until", endDate: "2027-03-10" });
  assert.equal(recurrenceExhausted(until, { today: "2027-03-10", generatedCount: 5 }), false);
  assert.equal(recurrenceExhausted(until, { today: "2027-03-11", generatedCount: 5 }), true);
  const count = rule({ kind: "daily", endKind: "count", endCount: 3 });
  assert.equal(recurrenceExhausted(count, { today: "2027-03-11", generatedCount: 2 }), false);
  assert.equal(recurrenceExhausted(count, { today: "2027-03-11", generatedCount: 3 }), true);
  assert.equal(recurrenceExhausted(rule({ kind: "daily" }), { today: "2099-01-01", generatedCount: 999 }), false);
});

test("nguồn của việc theo khoá: việc gốc / việc sinh từ lặp / việc theo mẫu", () => {
  assert.deepEqual(dedupeSourceOf("a1", null), { kind: "own" });
  assert.deepEqual(dedupeSourceOf("a1", dedupeKey({ brandId: "b", code: recurrenceCode("a1"), period: "2027-03-01" })), { kind: "own" });
  assert.deepEqual(dedupeSourceOf("c2", dedupeKey({ brandId: "b", code: recurrenceCode("a1"), period: "2027-03-02" })), { kind: "recurrence", originId: "a1" });
  assert.deepEqual(dedupeSourceOf("c3", dedupeKey({ brandId: "b", platform: "shopee", code: "ECOM_OPS:daily", period: "2027-03-02" })), {
    kind: "template",
    code: "ECOM_OPS:daily",
  });
});
