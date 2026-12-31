// node:test — chạy: npx tsx --test src/lib/meetings/meeting-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyRsvp,
  canTransition,
  editError,
  findMeetingConflicts,
  guestDecision,
  instantToVnLocal,
  MEETING_MSG,
  meetingAccess,
  meetingsByDay,
  meetingTimeError,
  nextAttendees,
  parseGuestEmails,
  rsvpCounts,
  visibleNotes,
  vnLocalToInstant,
  type MeetingCalendarItem,
  type MeetingFacts,
  type RsvpRow,
} from "./meeting-model";

const at = (iso: string) => new Date(iso);

test("AC3: kết thúc ≤ bắt đầu → lỗi, không lưu", () => {
  assert.equal(meetingTimeError(at("2026-12-29T03:00:00Z"), at("2026-12-29T03:00:00Z")), "endBeforeStart");
  assert.equal(meetingTimeError(at("2026-12-29T03:00:00Z"), at("2026-12-29T02:00:00Z")), "endBeforeStart");
  assert.equal(meetingTimeError(at("2026-12-29T03:00:00Z"), at("2026-12-29T04:00:00Z")), null);
  assert.equal(meetingTimeError(at("2026-12-29T03:00:00Z"), at("2026-12-30T03:01:00Z")), "tooLong");
  assert.equal(meetingTimeError(new Date("x"), at("2026-12-29T04:00:00Z")), "invalid");
});

test("ô datetime-local hiểu là giờ GMT+7, đổi qua lại không lệch", () => {
  const start = vnLocalToInstant("2026-12-29T09:30");
  assert.equal(start?.toISOString(), "2026-12-29T02:30:00.000Z");
  assert.equal(instantToVnLocal(start!), "2026-12-29T09:30");
  // 00:15 GMT+7 = 17:15 hôm trước theo UTC.
  assert.equal(vnLocalToInstant("2026-12-30T00:15")?.toISOString(), "2026-12-29T17:15:00.000Z");
  assert.equal(vnLocalToInstant("2026-02-31T09:00"), null);
  assert.equal(vnLocalToInstant("29/12/2026 09:00"), null);
});

test("khách mời: tách email, chữ thường, bỏ trùng, email sai riêng ra", () => {
  assert.deepEqual(parseGuestEmails(" A@x.com, b@y.vn;a@X.com\nsai-email  "), { emails: ["a@x.com", "b@y.vn"], invalid: ["sai-email"] });
  assert.deepEqual(parseGuestEmails(""), { emails: [], invalid: [] });
});

test("khách mời: chỉ CEO / Quản lý, phải kết nối Google và bật đồng bộ", () => {
  assert.equal(guestDecision({ canInvite: false, googleConnected: true, googleSync: true, count: 0 }), "ok");
  assert.equal(guestDecision({ canInvite: false, googleConnected: true, googleSync: true, count: 1 }), "denied");
  assert.equal(guestDecision({ canInvite: true, googleConnected: false, googleSync: true, count: 1 }), "needGoogle");
  assert.equal(guestDecision({ canInvite: true, googleConnected: true, googleSync: false, count: 1 }), "needGoogle");
  assert.equal(guestDecision({ canInvite: true, googleConnected: true, googleSync: true, count: 2 }), "ok");
  // OGS-372: sửa họp đến từ Google — khách đã có được giữ dù người sửa không có quyền mời khách; thêm khách mới thì vẫn chặn.
  assert.equal(guestDecision({ canInvite: false, googleConnected: true, googleSync: true, count: 2, newCount: 0 }), "ok");
  assert.equal(guestDecision({ canInvite: false, googleConnected: true, googleSync: true, count: 3, newCount: 1 }), "denied");
  assert.equal(guestDecision({ canInvite: false, googleConnected: false, googleSync: true, count: 2, newCount: 0 }), "needGoogle");
});

const facts = (over: Partial<MeetingFacts>): MeetingFacts => ({
  actorId: "u1",
  organizerId: "org",
  attendeeIds: ["a", "b", "c"],
  status: "SCHEDULED",
  isAdmin: false,
  spaceMember: false,
  ...over,
});

test("AC1: 3 người tham dự cùng xem được 1 cuộc họp; người ngoài thì không (trừ thành viên space / Admin)", () => {
  for (const id of ["a", "b", "c", "org"]) assert.equal(meetingAccess(facts({ actorId: id })).canView, true, id);
  assert.equal(meetingAccess(facts({ actorId: "x" })).canView, false);
  assert.equal(meetingAccess(facts({ actorId: "x", spaceMember: true })).canView, true);
  assert.equal(meetingAccess(facts({ actorId: "x", isAdmin: true })).canView, true);
});

test("mục 8: sửa / hủy / hoàn thành chỉ Organizer khi còn Đã lên lịch; RSVP chỉ người tham dự khi chưa hủy", () => {
  const org = meetingAccess(facts({ actorId: "org" }));
  assert.deepEqual([org.canEdit, org.canCancel, org.canComplete, org.canRsvp], [true, true, true, false]);
  const guest = meetingAccess(facts({ actorId: "a" }));
  assert.deepEqual([guest.canEdit, guest.canCancel, guest.canComplete, guest.canRsvp], [false, false, false, true]);
  const admin = meetingAccess(facts({ actorId: "x", isAdmin: true }));
  assert.equal(admin.canEdit, false);
  const cancelled = meetingAccess(facts({ actorId: "a", status: "CANCELLED" }));
  assert.equal(cancelled.canRsvp, false);
  assert.equal(meetingAccess(facts({ actorId: "a", status: "DONE" })).canRsvp, true);
  assert.equal(meetingAccess(facts({ actorId: "org", status: "CANCELLED" })).canEdit, false);
});

test("OGS-413 mục 8: tài liệu / biên bản / việc cần làm chỉ Chủ trì và người tham dự xem; thành viên space, Admin không dự họp → rỗng", () => {
  const notes = { prepDocs: [{ id: "d1" }], minutes: "Biên bản", actionItems: [{ id: "i1" }] };
  const empty = { prepDocs: [], minutes: null, actionItems: [] };
  for (const id of ["org", "a"]) {
    const can = meetingAccess(facts({ actorId: id }));
    assert.equal(can.canViewNotes, true, id);
    assert.deepEqual(visibleNotes(can, notes), notes, id);
  }
  // Thành viên space nhưng không dự họp: vẫn xem được cuộc họp, nhưng không thấy ghi chép.
  const member = meetingAccess(facts({ actorId: "x", spaceMember: true }));
  assert.equal(member.canView, true);
  assert.equal(member.canViewNotes, false);
  assert.deepEqual(visibleNotes(member, notes), empty);
  const admin = meetingAccess(facts({ actorId: "x", isAdmin: true }));
  assert.equal(admin.canView, true);
  assert.equal(admin.canViewNotes, false);
  assert.deepEqual(visibleNotes(admin, notes), empty);
});

test("mục 5: chỉ Đã lên lịch → Hoàn thành / Đã hủy; không mở lại cuộc họp đã hủy", () => {
  assert.equal(canTransition("SCHEDULED", "DONE"), true);
  assert.equal(canTransition("SCHEDULED", "CANCELLED"), true);
  assert.equal(canTransition("CANCELLED", "SCHEDULED"), false);
  assert.equal(canTransition("DONE", "CANCELLED"), false);
  assert.equal(canTransition("CANCELLED", "DONE"), false);
  assert.equal(editError({ isOrganizer: false }, "SCHEDULED"), MEETING_MSG.onlyOrganizer);
  assert.equal(editError({ isOrganizer: true }, "CANCELLED"), MEETING_MSG.cancelled);
  assert.equal(editError({ isOrganizer: true }, "DONE"), MEETING_MSG.done);
  assert.equal(editError({ isOrganizer: true }, "SCHEDULED"), null);
});

test("AC4: người tham dự bấm Từ chối → chỉ RSVP của người đó đổi", () => {
  const rows: RsvpRow[] = [
    { userId: "a", rsvp: "PENDING" },
    { userId: "b", rsvp: "ACCEPTED" },
    { userId: "c", rsvp: "TENTATIVE" },
  ];
  assert.deepEqual(applyRsvp(rows, "b", "DECLINED"), [
    { userId: "a", rsvp: "PENDING" },
    { userId: "b", rsvp: "DECLINED" },
    { userId: "c", rsvp: "TENTATIVE" },
  ]);
  assert.deepEqual(rsvpCounts(applyRsvp(rows, "b", "DECLINED")), { PENDING: 1, ACCEPTED: 0, TENTATIVE: 1, DECLINED: 1 });
});

test("AC7: sửa danh sách người tham dự giữ trả lời cũ, người mới Chờ trả lời, bỏ Organizer + trùng", () => {
  const prev: RsvpRow[] = [
    { userId: "a", rsvp: "ACCEPTED" },
    { userId: "b", rsvp: "DECLINED" },
  ];
  assert.deepEqual(nextAttendees(prev, ["b", "d", "org", "d"], "org"), [
    { userId: "b", rsvp: "DECLINED" },
    { userId: "d", rsvp: "PENDING" },
  ]);
});

test("trùng lịch: chồng giờ với lịch của Organizer / người tham dự → cảnh báo; chạm mép, chính nó không tính", () => {
  const busy = [
    { id: "m1", startAt: at("2026-12-29T02:00:00Z"), endAt: at("2026-12-29T03:00:00Z"), userId: "a", attendeeIds: [] },
    { id: "m2", startAt: at("2026-12-29T03:30:00Z"), endAt: at("2026-12-29T04:30:00Z"), userId: "x", attendeeIds: ["b"] },
    { id: "m3", startAt: at("2026-12-29T04:00:00Z"), endAt: at("2026-12-29T05:00:00Z"), userId: "c", attendeeIds: [] },
    { id: "self", startAt: at("2026-12-29T03:00:00Z"), endAt: at("2026-12-29T04:00:00Z"), userId: "org", attendeeIds: ["a"] },
  ];
  const out = findMeetingConflicts({ startAt: at("2026-12-29T03:00:00Z"), endAt: at("2026-12-29T04:00:00Z"), excludeId: "self" }, ["org", "a", "b", "c"], busy);
  assert.deepEqual(
    out.map((c) => [c.userId, c.busy.map((b) => b.startAt.toISOString())]),
    [["b", ["2026-12-29T03:30:00.000Z"]]],
  );
});

test("lịch Công việc V3: cuộc họp vào đúng ngày giờ VN, sắp theo giờ, không trùng khi ghép nhiều tháng", () => {
  const item = (id: string, startAt: string, endAt: string): MeetingCalendarItem => ({ id, title: id, startAt, endAt, status: "SCHEDULED", myRsvp: null });
  const byDay = meetingsByDay(
    [
      item("m2", "2026-12-29T07:00:00Z", "2026-12-29T08:00:00Z"),
      item("m1", "2026-12-29T02:00:00Z", "2026-12-29T03:00:00Z"),
      item("m1", "2026-12-29T02:00:00Z", "2026-12-29T03:00:00Z"),
      // 23:00 → 01:00 GMT+7 hôm sau: nằm ở ngày bắt đầu, kết thúc ghi 24:00.
      item("m3", "2026-12-30T16:00:00Z", "2026-12-30T18:00:00Z"),
      item("out", "2027-01-05T02:00:00Z", "2027-01-05T03:00:00Z"),
    ],
    { start: "2026-12-01", end: "2026-12-31" },
  );
  assert.deepEqual(
    byDay.get("2026-12-29")?.map((d) => `${d.time}-${d.endTime} ${d.id}`),
    ["09:00-10:00 m1", "14:00-15:00 m2"],
  );
  assert.deepEqual(byDay.get("2026-12-30")?.map((d) => `${d.time}-${d.endTime}`), ["23:00-24:00"]);
  assert.equal(byDay.has("2027-01-05"), false);
});
