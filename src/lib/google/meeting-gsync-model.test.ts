// node:test — chạy: npx tsx --test src/lib/google/meeting-gsync-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  afterFailure,
  apiCalendarId,
  attendeeKeys,
  badgeState,
  conflictInfo,
  eventPatchBody,
  failureKind,
  guardMaskedDescription,
  importable,
  instanceWindow,
  isLegacyCalendar,
  keyToInstant,
  legacyCalendarId,
  MAX_RETRIES,
  needsReconnect,
  newEventBody,
  nextPeople,
  normalizePlan,
  notifyOnPush,
  osEventId,
  osPatchFrom,
  osSyncFields,
  parseConflict,
  parseEvent,
  parseEventTime,
  parseSnapshot,
  planMerge,
  rsvpChanges,
  rsvpMap,
  UNTITLED,
  zonedToInstant,
  type SyncFields,
  type SyncSnapshot,
} from "@/lib/google/meeting-gsync-model";
import { agendaFromDescription } from "@/lib/meetings/meeting-guest-preview";

const OWNER = ["anna@ogs.vn", "cal123@group.calendar.google.com"];

const BASE: SyncFields = {
  title: "Họp tuần",
  description: "Agenda",
  start: "2027-01-05T02:00:00.000Z",
  end: "2027-01-05T03:00:00.000Z",
  location: "",
  attendees: ["guest@khach.com", "member@ogs.vn"],
};
const snap = (over: Partial<SyncSnapshot> = {}): SyncSnapshot => ({ os: { ...BASE }, google: { ...BASE }, rsvp: {}, own: true, ...over });

function rawEvent(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "evt1",
    status: "confirmed",
    etag: '"e1"',
    updated: "2027-01-01T00:00:00.000Z",
    iCalUID: "evt1@google.com",
    summary: "Họp tuần",
    description: "Agenda",
    start: { dateTime: "2027-01-05T09:00:00+07:00", timeZone: "Asia/Ho_Chi_Minh" },
    end: { dateTime: "2027-01-05T10:00:00+07:00", timeZone: "Asia/Ho_Chi_Minh" },
    organizer: { email: "cal123@group.calendar.google.com", self: true },
    attendees: [
      { email: "Member@ogs.vn", responseStatus: "accepted" },
      { email: "guest@khach.com", responseStatus: "needsAction" },
      { email: "room@resource.calendar.google.com", resource: true },
    ],
    ...over,
  };
}

// ---------- So 3 bên ----------

test("planMerge: chỉ Google đổi → lấy về OS; chỉ OS đổi → đẩy lên; cả 2 đổi khác trường → tự gộp", () => {
  const os = { ...BASE, title: "Họp tuần (OS)" };
  const google = { ...BASE, location: "Phòng 3" };
  assert.deepEqual(planMerge(snap(), os, google), { toOs: ["location"], toGoogle: ["title"], conflicts: [] });
});

test("planMerge: cùng trường đổi 2 phía, khác nhau → Xung đột (AC8); đổi giống nhau → không xung đột", () => {
  assert.deepEqual(planMerge(snap(), { ...BASE, title: "A" }, { ...BASE, title: "B" }).conflicts, ["title"]);
  assert.deepEqual(planMerge(snap(), { ...BASE, title: "A" }, { ...BASE, title: "A" }), { toOs: [], toGoogle: [], conflicts: [] });
});

test("planMerge: Google tự chuẩn hoá chữ (snapshot.google khác snapshot.os) → không coi là OS đổi, không đẩy lại", () => {
  const s = snap({ os: { ...BASE, description: "Agenda\n\nMở trên Ogs OS: x" }, google: { ...BASE, description: "Agenda Mở trên Ogs OS: x" } });
  assert.deepEqual(planMerge(s, s.os, s.google), { toOs: [], toGoogle: [], conflicts: [] });
});

test("planMerge: chưa từng khớp (event cũ / vừa ghép) → OS là nguồn, đẩy mọi trường khác", () => {
  assert.deepEqual(planMerge(null, { ...BASE, title: "X" }, BASE), { toOs: [], toGoogle: ["title"], conflicts: [] });
});

test("normalizePlan: OS đổi giờ bắt đầu, Google đổi giờ kết thúc → xung đột cả cặp giờ", () => {
  const plan = planMerge(snap(), { ...BASE, start: "2027-01-05T01:00:00.000Z" }, { ...BASE, end: "2027-01-05T04:00:00.000Z" });
  assert.deepEqual(normalizePlan(plan), { toOs: [], toGoogle: [], conflicts: ["start", "end"] });
});

test("guardMaskedDescription: họp có khách, Agenda có số bị che, Google sửa mô tả → Xung đột thay vì ghi đè Agenda", () => {
  const plan = planMerge(snap(), BASE, { ...BASE, description: "Ngân sách ••• — thêm mục 2", location: "Phòng 3" });
  assert.deepEqual(guardMaskedDescription(plan, true), { toOs: ["location"], toGoogle: [], conflicts: ["description"] });
  // Agenda không có số bị che → lấy mô tả Google như thường.
  assert.deepEqual(guardMaskedDescription(plan, false), { toOs: ["description", "location"], toGoogle: [], conflicts: [] });
});

test("conflictInfo / parseConflict: chỉ lưu giá trị Google của trường xung đột", () => {
  const info = conflictInfo(["title"], { ...BASE, title: "Google" }, '"e2"');
  assert.deepEqual(info, { fields: ["title"], google: { title: "Google" }, etag: '"e2"' });
  assert.deepEqual(parseConflict(JSON.parse(JSON.stringify(info))), info);
  assert.equal(parseConflict({ fields: ["la"], google: {} }), null);
  assert.equal(parseConflict(null), null);
});

test("parseSnapshot: JSON hỏng → null; RSVP lạ bị bỏ; own mặc định true", () => {
  assert.equal(parseSnapshot({ os: BASE }), null);
  const parsed = parseSnapshot({ os: BASE, google: BASE, rsvp: { "a@x.com": "ACCEPTED", "b@x.com": "maybe" } });
  assert.deepEqual(parsed?.rsvp, { "a@x.com": "ACCEPTED" });
  assert.equal(parsed?.own, true);
  assert.equal(parseSnapshot({ os: BASE, google: BASE, own: false })?.own, false);
});

// ---------- Lỗi + thử lại (AC9) ----------

test("failureKind: 429 / 5xx / mạng / quá hạn mức → thử lại; 401 → mất kết nối; 403 quyền / 400 → Lỗi", () => {
  assert.equal(failureKind({ status: 429 }), "retry");
  assert.equal(failureKind({ status: 503 }), "retry");
  assert.equal(failureKind({ network: true }), "retry");
  assert.equal(failureKind({ status: 403, reason: "rateLimitExceeded" }), "retry");
  assert.equal(failureKind({ status: 401 }), "auth");
  assert.equal(failureKind({ notConnected: true }), "auth");
  assert.equal(failureKind({ status: 403, reason: "forbidden" }), "fatal");
  assert.equal(failureKind({ status: 400 }), "fatal");
});

test("afterFailure: chờ tăng dần 1-2-4-8 phút, lần thứ 5 → Lỗi; mất kết nối → Chưa kết nối (giữ đếm)", () => {
  const now = new Date("2027-01-01T00:00:00.000Z");
  const waits = [0, 1, 2, 3].map((n) => afterFailure("retry", n, now));
  assert.deepEqual(waits.map((w) => w.syncState), ["PENDING", "PENDING", "PENDING", "PENDING"]);
  assert.deepEqual(waits.map((w) => (w.nextRetryAt!.getTime() - now.getTime()) / 60_000), [1, 2, 4, 8]);
  assert.deepEqual(afterFailure("retry", MAX_RETRIES - 1, now), { syncState: "ERROR", retryCount: MAX_RETRIES, nextRetryAt: null });
  assert.deepEqual(afterFailure("auth", 2, now), { syncState: "NOT_CONNECTED", retryCount: 2, nextRetryAt: null });
  assert.equal(afterFailure("fatal", 0, now).syncState, "ERROR");
});

// ---------- Đọc event Google ----------

test("parseEvent: giờ UTC, người được mời (bỏ phòng họp / Organizer / chủ lịch), RSVP, dấu Meeting", () => {
  const ev = parseEvent(rawEvent({ extendedProperties: { private: { ogsMeetingId: "m1" } } }), OWNER)!;
  assert.equal(ev.startAt?.toISOString(), "2027-01-05T02:00:00.000Z");
  assert.equal(ev.fields?.start, "2027-01-05T02:00:00.000Z");
  assert.deepEqual(ev.fields?.attendees, ["guest@khach.com", "member@ogs.vn"]);
  assert.deepEqual(rsvpMap(ev.attendees), { "member@ogs.vn": "ACCEPTED", "guest@khach.com": "PENDING" });
  assert.equal(ev.ogsMeetingId, "m1");
  assert.equal(ev.organizerSelf, true);
  assert.equal(ev.isRecurringMaster, false);
});

test("parseEvent: dấu cũ OGS-371 (shared.ogsMeeting) cũng chặn vòng lặp", () => {
  assert.equal(parseEvent(rawEvent({ extendedProperties: { shared: { ogsMeeting: "m9" } } }), OWNER)?.ogsMeetingId, "m9");
});

test("parseEvent: event đã hủy → fields null; event gốc chuỗi lặp; buổi của chuỗi có recurringEventId + originalStartTime", () => {
  assert.equal(parseEvent(rawEvent({ status: "cancelled" }), OWNER)?.fields, null);
  assert.equal(parseEvent(rawEvent({ recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"] }), OWNER)?.isRecurringMaster, true);
  const inst = parseEvent(
    rawEvent({ id: "evt1_20270112T020000Z", recurringEventId: "evt1", originalStartTime: { dateTime: "2027-01-12T09:00:00+07:00" } }),
    OWNER,
  )!;
  assert.equal(inst.isRecurringMaster, false);
  assert.equal(inst.recurringEventId, "evt1");
  assert.equal(inst.originalStartTime, "2027-01-12T09:00:00+07:00");
});

test("parseEvent: Organizer là người ngoài (event mời vào lịch OGS Meeting)", () => {
  const ev = parseEvent(rawEvent({ organizer: { email: "Boss@Partner.com" } }), OWNER)!;
  assert.equal(ev.organizerSelf, false);
  assert.equal(ev.organizerEmail, "boss@partner.com");
});

test("múi giờ (AC6): event tạo ở New York → giờ UTC đúng; dateTime không kèm offset → đọc theo start.timeZone", () => {
  assert.equal(parseEventTime({ dateTime: "2027-01-05T09:00:00-05:00", timeZone: "America/New_York" }, null)?.at.toISOString(), "2027-01-05T14:00:00.000Z");
  assert.equal(parseEventTime({ dateTime: "2027-01-05T09:00:00", timeZone: "America/New_York" }, null)?.at.toISOString(), "2027-01-05T14:00:00.000Z");
  assert.equal(parseEventTime({ dateTime: "2027-07-05T09:00:00", timeZone: "America/New_York" }, null)?.at.toISOString(), "2027-07-05T13:00:00.000Z");
  assert.equal(zonedToInstant("2027-01-05T09:00", "Asia/Ho_Chi_Minh")?.toISOString(), "2027-01-05T02:00:00.000Z");
});

test("event cả ngày giữ đúng ngày: 00:00 giờ VN; OS dựng lại vẫn là cả ngày", () => {
  const ev = parseEvent(rawEvent({ start: { date: "2027-01-05" }, end: { date: "2027-01-06" } }), OWNER)!;
  assert.equal(ev.allDay, true);
  assert.equal(ev.fields?.start, "2027-01-05");
  assert.equal(ev.startAt?.toISOString(), "2027-01-04T17:00:00.000Z");
  const os = osSyncFields({
    title: "x",
    description: "",
    startAt: ev.startAt!,
    endAt: ev.endAt!,
    location: null,
    attendeeEmails: [],
    allDayHint: true,
  });
  assert.equal(os.start, "2027-01-05");
  assert.equal(os.end, "2027-01-06");
  assert.equal(keyToInstant("2027-01-05")?.toISOString(), "2027-01-04T17:00:00.000Z");
  // Đã đổi sang giờ cụ thể ở OS → không còn cả ngày.
  assert.equal(osSyncFields({ ...osInput(), startAt: new Date("2027-01-05T02:00:00Z"), allDayHint: true }).start, "2027-01-05T02:00:00.000Z");
});

function osInput() {
  return {
    title: "x",
    description: "",
    startAt: new Date("2027-01-04T17:00:00.000Z"),
    endAt: new Date("2027-01-05T17:00:00.000Z"),
    location: null,
    attendeeEmails: [],
    allDayHint: false,
  };
}

test("attendeeKeys: bỏ Organizer, chính lịch, lịch nhóm, email chủ lịch; chữ thường, sắp xếp", () => {
  const list = [
    { email: "z@x.com", rsvp: "PENDING" as const, organizer: false, self: false, raw: {} },
    { email: "anna@ogs.vn", rsvp: "ACCEPTED" as const, organizer: false, self: false, raw: {} },
    { email: "cal123@group.calendar.google.com", rsvp: "ACCEPTED" as const, organizer: true, self: true, raw: {} },
    { email: "a@x.com", rsvp: "PENDING" as const, organizer: false, self: false, raw: {} },
  ];
  assert.deepEqual(attendeeKeys(list, OWNER), ["a@x.com", "z@x.com"]);
});

// ---------- OS → Google ----------

test("eventPatchBody: chỉ trường cần đẩy + dấu Meeting; đổi 1 đầu giờ gửi cả 2; người được mời giữ trả lời cũ", () => {
  const current = parseEvent(rawEvent(), OWNER)!.attendees;
  const body = eventPatchBody({ ...BASE, attendees: ["member@ogs.vn", "new@x.com"] }, ["start", "attendees"], { meetingId: "m1", current });
  assert.deepEqual(Object.keys(body).sort(), ["attendees", "end", "extendedProperties", "start"]);
  assert.deepEqual(body.extendedProperties, { private: { ogsMeetingId: "m1" }, shared: { ogsMeeting: "m1" } });
  assert.deepEqual(body.start, { dateTime: BASE.start, timeZone: "Asia/Ho_Chi_Minh" });
  const attendees = body.attendees as Array<Record<string, unknown>>;
  assert.deepEqual(
    attendees.map((a) => [a.email, a.responseStatus ?? null]),
    [
      ["Member@ogs.vn", "accepted"],
      ["new@x.com", null],
    ],
  );
  assert.deepEqual(eventPatchBody({ ...BASE, start: "2027-01-05", end: "2027-01-06" }, ["start"], { meetingId: "m1", current: [] }).end, { date: "2027-01-06" });
});

test("newEventBody: id OS tự đặt, đủ người được mời, có Meet, người được mời không tự sửa", () => {
  const body = newEventBody(BASE, { meetingId: "m1", eventId: "ogsabc12", conferenceRequestId: "req" });
  assert.equal(body.id, "ogsabc12");
  assert.equal((body.attendees as unknown[]).length, 2);
  assert.equal(body.guestsCanModify, false);
  assert.ok(body.conferenceData);
});

test("osEventId: chỉ chữ a–v + số, dài 43, cố định theo đầu vào (thử lại không tạo event thứ 2)", () => {
  const id = osEventId("ABCDEF0123456789abcdef0123456789abcdef0123456789");
  assert.match(id, /^[a-v0-9]{5,1024}$/);
  assert.equal(id.length, 43);
  assert.equal(id, osEventId("ABCDEF0123456789abcdef0123456789abcdef0123456789"));
});

test("notifyOnPush: chỉ gửi mail khi đổi giờ / người", () => {
  assert.equal(notifyOnPush(["title", "description"]), false);
  assert.equal(notifyOnPush(["end"]), true);
  assert.equal(notifyOnPush(["attendees"]), true);
});

test("lịch cũ OGS-371: primary:<người> gọi API bằng 'primary'", () => {
  assert.equal(legacyCalendarId("u1"), "primary:u1");
  assert.equal(isLegacyCalendar("primary:u1"), true);
  assert.equal(apiCalendarId("primary:u1"), "primary");
  assert.equal(apiCalendarId("cal123@group.calendar.google.com"), "cal123@group.calendar.google.com");
});

// ---------- Google → OS ----------

test("osPatchFrom: tiêu đề trống → chữ mặc định; mô tả → Agenda (bỏ HTML + dòng link Ogs OS); giờ; địa điểm", () => {
  const patch = osPatchFrom(
    ["title", "description", "start", "location"],
    { title: "  ", description: "Chốt<br>KPI\n\nMở trên Ogs OS: https://os/x", start: "2027-01-06T02:00:00.000Z", location: " P3 " },
    agendaFromDescription,
  );
  assert.equal(patch.title, UNTITLED);
  assert.equal(patch.notes, "Chốt\nKPI");
  assert.equal(patch.startAt?.toISOString(), "2027-01-06T02:00:00.000Z");
  assert.equal(patch.location, "P3");
});

test("rsvpChanges: chỉ người vừa đổi trên Google (AC5)", () => {
  assert.deepEqual(rsvpChanges({ "a@x.com": "PENDING", "b@x.com": "ACCEPTED" }, { "a@x.com": "DECLINED", "b@x.com": "ACCEPTED" }), { "a@x.com": "DECLINED" });
});

test("nextPeople: email Google → người OGS / khách ngoài; người không có email giữ nguyên; bỏ Chủ trì và trùng", () => {
  const out = nextPeople({
    googleEmails: ["member@ogs.vn", "guest@khach.com", "organizer@ogs.vn", "team@group.calendar.google.com"],
    googleRsvp: { "member@ogs.vn": "ACCEPTED", "guest@khach.com": "TENTATIVE" },
    userByEmail: new Map([
      ["member@ogs.vn", "u2"],
      ["organizer@ogs.vn", "u1"],
    ]),
    organizerId: "u1",
    current: [
      { userId: "u3", rsvp: "ACCEPTED", email: "left@ogs.vn" },
      { userId: "u4", rsvp: "DECLINED", email: null },
    ],
    currentGuests: [],
  });
  assert.deepEqual(out.attendees, [
    { userId: "u4", rsvp: "DECLINED" },
    { userId: "u2", rsvp: "ACCEPTED" },
  ]);
  assert.deepEqual(out.guests, [{ email: "guest@khach.com", rsvp: "TENTATIVE" }]);
});

test("importable: event đơn kết thúc quá 30 ngày → không nhập; buổi họp lặp chỉ trong 90 ngày tới", () => {
  const now = new Date("2027-01-01T00:00:00.000Z");
  const day = 86_400_000;
  const at = (offsetDays: number) => new Date(now.getTime() + offsetDays * day);
  assert.equal(importable({ startAt: at(-40), endAt: at(-40), recurringEventId: null }, now), false);
  assert.equal(importable({ startAt: at(-10), endAt: at(-10), recurringEventId: null }, now), true);
  assert.equal(importable({ startAt: at(200), endAt: at(200), recurringEventId: null }, now), true);
  assert.equal(importable({ startAt: at(30), endAt: at(30), recurringEventId: "r" }, now), true);
  assert.equal(importable({ startAt: at(95), endAt: at(95), recurringEventId: "r" }, now), false);
  assert.equal(importable({ startAt: at(-3), endAt: at(-3), recurringEventId: "r" }, now), false);
  const w = instanceWindow(now);
  assert.equal(w.timeMin, now.toISOString());
  assert.equal(new Date(w.timeMax).getTime() - now.getTime(), 90 * day);
});

// ---------- Badge ----------

test("badgeState: 5 trạng thái theo dòng ghép của Chủ trì + kết nối", () => {
  const base = { googleSync: true, linkState: null, organizerConnected: true, organizerCalendarReady: true, isLegacy: false, createError: null };
  assert.equal(badgeState({ ...base, googleSync: false }), null);
  assert.equal(badgeState({ ...base, organizerConnected: false, linkState: "SYNCED" }), "NOT_CONNECTED");
  assert.equal(badgeState({ ...base, organizerCalendarReady: false }), "NOT_CONNECTED");
  assert.equal(badgeState(base), "PENDING");
  assert.equal(badgeState({ ...base, createError: "x" }), "ERROR");
  assert.equal(badgeState({ ...base, linkState: "CONFLICT", organizerCalendarReady: false }), "CONFLICT");
  // Event cũ trên lịch chính vẫn đồng bộ được khi chưa kết nối lại.
  assert.equal(badgeState({ ...base, linkState: "SYNCED", isLegacy: true, organizerCalendarReady: false }), "SYNCED");
});

test("needsReconnect: thiếu quyền calendar.app.created / chưa ghi quyền / đổi tài khoản → nhắc kết nối lại", () => {
  assert.equal(needsReconnect({ accountEmail: null, sync: null }), false);
  assert.equal(needsReconnect({ accountEmail: "a@x.com", sync: null }), true);
  assert.equal(needsReconnect({ accountEmail: "a@x.com", sync: { appScope: false, googleEmail: "a@x.com" } }), true);
  assert.equal(needsReconnect({ accountEmail: "a@x.com", sync: { appScope: true, googleEmail: "b@x.com" } }), true);
  assert.equal(needsReconnect({ accountEmail: "A@x.com", sync: { appScope: true, googleEmail: "a@x.com" } }), false);
});

// ---------- Kịch bản 2 chiều (luật ghép lại với nhau) ----------

test("kịch bản: OS tạo → Google sửa giờ → OS lấy giờ mới → OS sửa tiêu đề → chỉ đẩy tiêu đề; mapping giữ nguyên (AC3)", () => {
  let snapshot = snap();
  // Google dời 1 giờ.
  const google1 = { ...BASE, start: "2027-01-05T03:00:00.000Z", end: "2027-01-05T04:00:00.000Z" };
  const plan1 = normalizePlan(planMerge(snapshot, BASE, google1));
  assert.deepEqual(plan1, { toOs: ["start", "end"], toGoogle: [], conflicts: [] });
  const patch = osPatchFrom(plan1.toOs, google1, agendaFromDescription);
  const os1 = { ...BASE, start: patch.startAt!.toISOString(), end: patch.endAt!.toISOString() };
  snapshot = { ...snapshot, os: os1, google: google1 };
  // OS sửa tiêu đề.
  const os2 = { ...os1, title: "Họp tuần — chốt" };
  assert.deepEqual(planMerge(snapshot, os2, google1), { toOs: [], toGoogle: ["title"], conflicts: [] });
});

test("kịch bản xung đột (AC8): giữ bản OS → đẩy; lấy bản Google → ghi vào OS rồi không còn khác", () => {
  const s = snap();
  const os = { ...BASE, title: "OS" };
  const google = { ...BASE, title: "Google" };
  const plan = planMerge(s, os, google);
  assert.deepEqual(plan.conflicts, ["title"]);
  const info = conflictInfo(plan.conflicts, google, '"e2"');
  // Lấy bản Google: OS nhận tiêu đề Google; snapshot của trường đó = 2 bản mới → so lại không còn gì.
  const taken = osPatchFrom(info.fields, info.google, agendaFromDescription);
  const osAfter = { ...os, title: taken.title! };
  const nextSnap = { ...s, os: { ...s.os, title: osAfter.title }, google: { ...s.google, title: "Google" } };
  assert.deepEqual(planMerge(nextSnap, osAfter, google), { toOs: [], toGoogle: [], conflicts: [] });
});
