// node:test — chạy: npx tsx --test src/lib/my-work-google-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GoogleCalendarEvent } from "@/lib/calendar-w14/calendar-w14-model";
import { parseGoogleEvents } from "@/lib/google/calendar-events-model";
import {
  combineGoogleMonths,
  googleByDay,
  googleMarkedDays,
  monthSpan,
  monthsToLoad,
  splitGoogleEvent,
  workCalendarHref,
  type GoogleMonthState,
} from "./my-work-google-model";

// Sự kiện giả (máy dev không có OAuth Google) — spec OGS-350 mục 11.

const ev = (over: Partial<GoogleCalendarEvent> & { id: string; day: string }): GoogleCalendarEvent => ({
  title: over.id,
  time: null,
  endTime: null,
  link: null,
  ...over,
});

const DEC = monthSpan("2026-12-15");

test("AC1: 2 họp 29/12 (11:00, 14:00) → ô 29/12 có 2 mục đúng giờ, theo giờ", () => {
  const byDay = googleByDay(
    [ev({ id: "b", title: "Họp chiều", day: "2026-12-29", time: "14:00", endTime: "15:00" }), ev({ id: "a", title: "Họp trưa", day: "2026-12-29", time: "11:00", endTime: "12:00" })],
    DEC,
  );
  const list = byDay.get("2026-12-29")!;
  assert.deepEqual(
    list.map((e) => [e.time, e.endTime, e.title, e.part]),
    [
      ["11:00", "12:00", "Họp trưa", "single"],
      ["14:00", "15:00", "Họp chiều", "single"],
    ],
  );
});

test("AC3: sự kiện OS đã đẩy sang Google bị bỏ ngay ở bước đọc → không có chip Google trùng", () => {
  const json = {
    items: [
      { id: "os", summary: "Gửi báo giá", start: { date: "2026-12-29" }, end: { date: "2026-12-30" }, extendedProperties: { private: { ogsPush: "1", ogsKind: "work_item", ogsId: "w1" } } },
      { id: "g", summary: "Họp đối tác", start: { dateTime: "2026-12-29T11:00:00+07:00" }, end: { dateTime: "2026-12-29T12:00:00+07:00" } },
    ],
  };
  const byDay = googleByDay(parseGoogleEvents(json, "-"), DEC);
  assert.deepEqual(byDay.get("2026-12-29")!.map((e) => e.id), ["g"]);
});

test("Q2-A: họp có giờ kéo nhiều ngày → mọi ngày: đầu (từ giờ) · giữa (cả ngày) · cuối (đến giờ)", () => {
  const pieces = splitGoogleEvent(ev({ id: "x", day: "2026-12-29", time: "14:00", endDay: "2026-12-31", endClock: "11:30" }), DEC);
  assert.deepEqual(
    pieces.map((p) => [p.day, p.part, p.allDay, p.time, p.endTime]),
    [
      ["2026-12-29", "start", false, "14:00", null],
      ["2026-12-30", "middle", true, null, null],
      ["2026-12-31", "end", false, null, "11:30"],
    ],
  );
});

test("Q2-A: họp cả ngày kéo nhiều ngày qua tháng → chỉ giữ ngày trong khoảng; ngày nào cũng cả ngày", () => {
  const event = ev({ id: "y", day: "2026-12-30", endDay: "2027-01-02" });
  assert.deepEqual(splitGoogleEvent(event, DEC).map((p) => [p.day, p.allDay]), [
    ["2026-12-30", true],
    ["2026-12-31", true],
  ]);
  assert.deepEqual(splitGoogleEvent(event, monthSpan("2027-01-01")).map((p) => p.day), ["2027-01-01", "2027-01-02"]);
  // Họp bắt đầu trước khoảng (Google vẫn trả về vì còn kéo vào khoảng).
  assert.deepEqual(splitGoogleEvent(ev({ id: "z", day: "2026-11-30", endDay: "2026-12-01" }), DEC).map((p) => p.day), ["2026-12-01"]);
});

test("1 ngày: cả ngày trước, rồi theo giờ; trùng id + ngày (2 tháng cùng trả) giữ 1", () => {
  const all = ev({ id: "all", title: "Nghỉ lễ", day: "2026-12-31" });
  const byDay = googleByDay([ev({ id: "t", day: "2026-12-31", time: "09:00", endTime: "10:00" }), all, all], DEC);
  assert.deepEqual(byDay.get("2026-12-31")!.map((e) => e.id), ["all", "t"]);
});

test("monthsToLoad: tuần qua 2 tháng → 2 tháng; thêm tháng lịch nhỏ, không trùng", () => {
  assert.deepEqual(monthsToLoad({ start: "2026-12-28", end: "2027-01-03" }), ["2026-12-01", "2027-01-01"]);
  assert.deepEqual(monthsToLoad({ start: "2026-12-29", end: "2026-12-29" }, ["2026-12-01", "2026-11-05"]), ["2026-11-01", "2026-12-01"]);
});

test("combineGoogleMonths: chưa kết nối / hết hạn → nhắc kết nối; lỗi 1 tháng → vẫn có họp tháng kia", () => {
  const ok = (id: string): GoogleMonthState => ({ status: "ok", email: "a@x.vn", fetchedAt: "", events: [ev({ id, day: "2026-12-29" })] });
  const months = ["2026-12-01", "2027-01-01"];
  assert.equal(combineGoogleMonths(months, new Map([["2026-12-01", { status: "disconnected" }]])).view.status, "disconnected");
  assert.equal(combineGoogleMonths(months, new Map<string, GoogleMonthState>([["2026-12-01", ok("a")], ["2027-01-01", { status: "reconnect" }]])).view.status, "reconnect");
  const partial = combineGoogleMonths(months, new Map<string, GoogleMonthState>([["2026-12-01", ok("a")], ["2027-01-01", { status: "error", email: "a@x.vn", message: "Lỗi" }]]));
  assert.deepEqual(partial.view, { status: "ok", error: "Lỗi" });
  assert.deepEqual(partial.events.map((e) => e.id), ["a"]);
  assert.equal(combineGoogleMonths(months, new Map<string, GoogleMonthState>([["2026-12-01", ok("a")]])).view.status, "loading");
  const allError = combineGoogleMonths(["2026-12-01"], new Map<string, GoogleMonthState>([["2026-12-01", { status: "error", email: "", message: "Lỗi" }]]));
  assert.deepEqual(allError.view, { status: "error", message: "Lỗi" });
});

test("AC2: ngày có họp có chấm (chỉ trong tháng đang xem)", () => {
  const byDay = googleByDay([ev({ id: "a", day: "2026-12-29", time: "11:00" }), ev({ id: "b", day: "2026-12-30", endDay: "2027-01-01" })], { start: "2026-12-01", end: "2027-01-31" });
  assert.deepEqual([...googleMarkedDays(byDay, DEC)].sort(), ["2026-12-29", "2026-12-30", "2026-12-31"]);
});

test("AC8: link /calendar cũ trên máy tính → Công việc chế độ Lịch, giữ ngày + Tháng / Tuần", () => {
  assert.equal(workCalendarHref({ view: "calendar", date: "2026-12-30", today: "2026-12-28" }), "/calendar?view=tasks&plan=month&date=2026-12-30&mode=calendar");
  assert.equal(workCalendarHref({ view: "week", date: null, today: "2026-12-28" }), "/calendar?view=tasks&plan=week&date=2026-12-28&mode=calendar");
});
