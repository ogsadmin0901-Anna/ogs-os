// node:test — chạy: npx tsx --test src/lib/google/meet-event.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attendeeEmailList,
  buildEventBody,
  conferencePending,
  isOsMeetingEvent,
  meetEventChange,
  meetUrlOf,
  type MeetEventInput,
} from "@/lib/google/meet-event";

const BASE: MeetEventInput = {
  title: "Họp sprint",
  notes: "Chuẩn bị demo",
  startAt: new Date("2026-10-31T02:00:00.000Z"),
  endAt: new Date("2026-10-31T03:00:00.000Z"),
  attendeeEmails: ["b@gmail.com"],
  qmsUrl: "https://qms.arena.vn/calendar?date=2026-10-31",
};

test("attendeeEmailList: chữ thường, bỏ trùng / sai định dạng / trống / người tổ chức, sắp xếp", () => {
  assert.deepEqual(
    attendeeEmailList(["B@gmail.com", "a@gmail.com", "b@gmail.com", "khong-phai-email", null, undefined, "  ", "Host@Gmail.com"], "host@gmail.com"),
    ["a@gmail.com", "b@gmail.com"],
  );
  assert.deepEqual(attendeeEmailList([], null), []);
});

test("buildEventBody: giờ VN, người mời, mô tả kèm link QMS; có requestId mới xin tạo phòng Meet", () => {
  const body = buildEventBody(BASE, "req-1");
  assert.equal(body.summary, "Họp sprint");
  assert.deepEqual(body.start, { dateTime: "2026-10-31T02:00:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  assert.deepEqual(body.attendees, [{ email: "b@gmail.com" }]);
  assert.equal(body.description, "Chuẩn bị demo\n\nMở trên Ogs OS: https://qms.arena.vn/calendar?date=2026-10-31");
  assert.deepEqual(body.conferenceData, { createRequest: { requestId: "req-1", conferenceSolutionKey: { type: "hangoutsMeet" } } });
  assert.equal(body.guestsCanModify, false);
  assert.equal("conferenceData" in buildEventBody(BASE), false);
  assert.equal(buildEventBody({ ...BASE, notes: null, qmsUrl: null }).description, "");
});

test("meetUrlOf: lấy link video từ entryPoints / hangoutLink, chỉ nhận meet.google.com", () => {
  assert.equal(
    meetUrlOf({ conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:+1" }, { entryPointType: "video", uri: "https://meet.google.com/abc-defg-hij" }] } }),
    "https://meet.google.com/abc-defg-hij",
  );
  assert.equal(meetUrlOf({ hangoutLink: "https://meet.google.com/xyz-abcd-efg" }), "https://meet.google.com/xyz-abcd-efg");
  assert.equal(meetUrlOf({ hangoutLink: "https://evil.com/meet" }), null);
  assert.equal(meetUrlOf({ hangoutLink: "javascript:alert(1)" }), null);
  assert.equal(meetUrlOf({}), null);
  assert.equal(conferencePending({ conferenceData: { createRequest: { status: { statusCode: "pending" } } } }), true);
  assert.equal(conferencePending({ conferenceData: { createRequest: { status: { statusCode: "success" } } } }), false);
});

test("meetEventChange: dời giờ / đổi người → cập nhật + mail; sửa chữ → cập nhật im lặng; không đổi → không gọi", () => {
  assert.deepEqual(meetEventChange(BASE, { ...BASE }), { changed: false, notify: false });
  assert.deepEqual(meetEventChange(BASE, { ...BASE, endAt: new Date("2026-10-31T03:30:00.000Z") }), { changed: true, notify: true });
  assert.deepEqual(meetEventChange(BASE, { ...BASE, attendeeEmails: ["b@gmail.com", "c@gmail.com"] }), { changed: true, notify: true });
  assert.deepEqual(meetEventChange(BASE, { ...BASE, title: "Họp sprint 12" }), { changed: true, notify: false });
  assert.deepEqual(meetEventChange(BASE, { ...BASE, notes: "Khác" }), { changed: true, notify: false });
});

test("OGS-371: cuộc họp → ô Vị trí + Meeting ID ở extendedProperties.shared; đổi địa điểm = có thay đổi (không gửi mail)", () => {
  const body = buildEventBody({ ...BASE, location: " Phòng họp 2 ", meetingId: "tb1" });
  assert.equal(body.location, "Phòng họp 2");
  assert.deepEqual(body.extendedProperties, { shared: { ogsMeeting: "tb1" } });
  assert.equal("location" in buildEventBody(BASE), false);
  assert.equal("extendedProperties" in buildEventBody(BASE), false);
  assert.deepEqual(meetEventChange({ ...BASE, location: "A" }, { ...BASE, location: "B" }), { changed: true, notify: false });
  assert.equal(isOsMeetingEvent({ extendedProperties: { shared: { ogsMeeting: "tb1" } } }), true);
  assert.equal(isOsMeetingEvent({ extendedProperties: { private: { ogsMeeting: "tb1" } } }), false);
  assert.equal(isOsMeetingEvent(null), false);
});
