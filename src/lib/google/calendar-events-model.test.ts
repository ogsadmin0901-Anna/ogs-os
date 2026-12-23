// node:test — chạy: npx tsx --test src/lib/google/calendar-events-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPageToken, parseGoogleEvent, parseGoogleEvents } from "./calendar-events-model";

// Giả lập JSON events.list của Google (máy dev không có OAuth — spec mục 11).

test("sự kiện có giờ → ngày + giờ VN, link Google", () => {
  const event = parseGoogleEvent(
    {
      id: "abc",
      summary: "Họp đối tác",
      start: { dateTime: "2026-12-23T09:30:00+07:00" },
      end: { dateTime: "2026-12-23T10:15:00+07:00" },
      htmlLink: "https://www.google.com/calendar/event?eid=YWJj",
    },
    "(Không có tiêu đề)",
  );
  assert.deepEqual(event, { id: "abc", title: "Họp đối tác", day: "2026-12-23", time: "09:30", endTime: "10:15", link: "https://www.google.com/calendar/event?eid=YWJj" });
});

test("giờ UTC quy về giờ VN (qua nửa đêm sang ngày sau)", () => {
  const event = parseGoogleEvent({ id: "x", summary: "Gọi", start: { dateTime: "2026-12-23T18:00:00Z" }, end: { dateTime: "2026-12-23T19:00:00Z" } }, "-")!;
  assert.equal(event.day, "2026-12-24");
  assert.equal(event.time, "01:00");
  assert.equal(event.link, null);
});

test("sự kiện cả ngày → không có giờ; thiếu tiêu đề → chữ mặc định", () => {
  const event = parseGoogleEvent({ id: "d", start: { date: "2026-12-25" }, end: { date: "2026-12-26" } }, "(Không có tiêu đề)")!;
  assert.equal(event.day, "2026-12-25");
  assert.equal(event.time, null);
  assert.equal(event.title, "(Không có tiêu đề)");
});

test("bỏ sự kiện đã huỷ / thiếu id / thiếu giờ; link lạ không thành link", () => {
  assert.equal(parseGoogleEvent({ id: "c", status: "cancelled", start: { date: "2026-12-25" } }, "-"), null);
  assert.equal(parseGoogleEvent({ summary: "x", start: { date: "2026-12-25" } }, "-"), null);
  assert.equal(parseGoogleEvent({ id: "n", summary: "x" }, "-"), null);
  assert.equal(parseGoogleEvent({ id: "j", start: { date: "2026-12-25" }, htmlLink: "javascript:alert(1)" }, "-")!.link, null);
});

test("parseGoogleEvents + nextPageToken", () => {
  const json = { items: [{ id: "a", start: { date: "2026-12-01" } }, { id: "b", status: "cancelled" }], nextPageToken: "p2" };
  assert.deepEqual(parseGoogleEvents(json, "-").map((e) => e.id), ["a"]);
  assert.equal(nextPageToken(json), "p2");
  assert.equal(nextPageToken({ items: [] }), null);
  assert.deepEqual(parseGoogleEvents(null, "-"), []);
});

test("OGS-217: sự kiện OS tự đẩy sang Google không hiện lại ở thẻ Google (mục OS đã có trên Lịch)", () => {
  const pushed = { id: "p", summary: "Gửi báo giá", start: { date: "2026-12-25" }, extendedProperties: { private: { ogsPush: "1", ogsKind: "work_item", ogsId: "w1" } } };
  const own = { id: "o", summary: "Sinh nhật", start: { date: "2026-12-25" }, extendedProperties: { private: { other: "1" } } };
  assert.deepEqual(parseGoogleEvents({ items: [pushed, own] }, "-").map((e) => e.id), ["o"]);
});
