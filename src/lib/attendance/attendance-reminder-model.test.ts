import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ATTENDANCE_REMINDER_LINK,
  ATTENDANCE_REMINDER_TYPE,
  attendanceKindsByTime,
  attendanceReminderFrom,
  attendanceReminderNotification,
  attendanceRemindersDue,
  isAttendanceReminderRecipient,
  isAttendanceWorkDay,
  isConfirmedHolidayStatus,
  isoWeekdayOf,
  needsAttendanceReminder,
  shouldSendAttendanceReminder,
  type AttendanceReminderFacts,
  type AttendanceReminderKind,
} from "./attendance-reminder-model";
import { notificationGroupOf } from "@/lib/notifications/notification-model";
import { isWebPushNotificationType } from "@/lib/push/web-push-model";

// OGS-377 — luật "ai được nhắc Check in / Check out, lúc nào".

const T2_T6 = [1, 2, 3, 4, 5];
/** Giờ VN (UTC+7) → thời điểm. 2026-12-29 là Thứ 3, 2027-01-02 là Thứ 7, 2027-01-03 là CN. */
const vn = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00+07:00`);
const TUE = "2026-12-29";
const SAT = "2027-01-02";
const SUN = "2027-01-03";
const staff = { role: "USER", locked: false, username: "an.thien" };

const facts = (over: Partial<AttendanceReminderFacts> = {}): AttendanceReminderFacts => ({
  now: vn(TUE, "09:00"),
  workWeekdays: T2_T6,
  isConfirmedHoliday: false,
  user: staff,
  today: null,
  alreadyReminded: false,
  ...over,
});
const send = (kind: AttendanceReminderKind, over: Partial<AttendanceReminderFacts> = {}) => shouldSendAttendanceReminder(kind, facts(over));

test("thứ ISO và ngày làm việc theo Cài đặt chấm công", () => {
  assert.equal(isoWeekdayOf(TUE), 2);
  assert.equal(isoWeekdayOf(SAT), 6);
  assert.equal(isoWeekdayOf(SUN), 7);
  assert.equal(isAttendanceWorkDay(TUE, T2_T6, false), true);
  assert.equal(isAttendanceWorkDay(SAT, T2_T6, false), false);
  assert.equal(isAttendanceWorkDay(SAT, [...T2_T6, 6], false), true, "công ty làm cả Thứ 7");
  assert.equal(isAttendanceWorkDay(TUE, T2_T6, true), false, "ngày lễ Đã xác nhận");
});

test("chỉ ngày lễ Đã xác nhận mới tính là ngày nghỉ", () => {
  assert.equal(isConfirmedHolidayStatus("confirmed"), true);
  assert.equal(isConfirmedHolidayStatus("unconfirmed"), false);
  assert.equal(isConfirmedHolidayStatus(null), false);
});

test("giờ bắt đầu gửi: Check in 09:00, Check out 18:00 giờ VN", () => {
  assert.equal(attendanceReminderFrom("check_in", TUE).toISOString(), "2026-12-29T02:00:00.000Z");
  assert.equal(attendanceReminderFrom("check_out", TUE).toISOString(), "2026-12-29T11:00:00.000Z");
  assert.deepEqual(attendanceKindsByTime(vn(TUE, "08:50")), []);
  assert.deepEqual(attendanceKindsByTime(vn(TUE, "09:00")), ["check_in"]);
  assert.deepEqual(attendanceKindsByTime(vn(TUE, "17:30")), ["check_in"]);
  assert.deepEqual(attendanceKindsByTime(vn(TUE, "18:00")), ["check_in", "check_out"]);
  assert.deepEqual(attendanceKindsByTime(vn(TUE, "23:59")), ["check_in", "check_out"], "quét muộn vẫn gửi tới hết ngày");
  assert.deepEqual(attendanceKindsByTime(vn("2026-12-30", "00:00")), [], "qua 0h là ngày mới, chưa tới giờ");
});

test("ngày nghỉ / ngày lễ → không loại nhắc nào", () => {
  assert.deepEqual(attendanceRemindersDue(vn(TUE, "18:30"), { workWeekdays: T2_T6, isConfirmedHoliday: false }), ["check_in", "check_out"]);
  assert.deepEqual(attendanceRemindersDue(vn(SAT, "18:30"), { workWeekdays: T2_T6, isConfirmedHoliday: false }), []);
  assert.deepEqual(attendanceRemindersDue(vn(SUN, "09:30"), { workWeekdays: T2_T6, isConfirmedHoliday: false }), []);
  assert.deepEqual(attendanceRemindersDue(vn(TUE, "18:30"), { workWeekdays: T2_T6, isConfirmedHoliday: true }), []);
});

test("chấm công hôm nay quyết định cần nhắc loại nào", () => {
  const inOnly = { checkInAt: vn(TUE, "08:50"), checkOutAt: null };
  const done = { checkInAt: vn(TUE, "08:50"), checkOutAt: vn(TUE, "17:30") };
  assert.equal(needsAttendanceReminder("check_in", null), true);
  assert.equal(needsAttendanceReminder("check_in", inOnly), false);
  assert.equal(needsAttendanceReminder("check_out", null), false);
  assert.equal(needsAttendanceReminder("check_out", inOnly), true);
  assert.equal(needsAttendanceReminder("check_out", done), false);
});

test("người nhận: không khoá, không Agent / hệ thống, không tài khoản duyệt app", () => {
  assert.equal(isAttendanceReminderRecipient(staff), true);
  assert.equal(isAttendanceReminderRecipient({ ...staff, locked: true }), false);
  assert.equal(isAttendanceReminderRecipient({ ...staff, role: "SYSTEM" }), false);
  assert.equal(isAttendanceReminderRecipient({ ...staff, username: "appreview" }), false);
});

test("AC5 / AC6 — nhắc Check in", () => {
  assert.equal(send("check_in", { now: vn(TUE, "08:50") }), false, "8:50 chưa tới giờ");
  assert.equal(send("check_in", { now: vn(TUE, "09:00") }), true, "D chưa check in lúc 9:00");
  assert.equal(send("check_in", { now: vn(TUE, "09:00"), today: { checkInAt: vn(TUE, "08:50"), checkOutAt: null } }), false, "E check in 8:50");
  assert.equal(send("check_in", { now: vn(TUE, "17:30") }), true, "quét muộn vẫn gửi");
  assert.equal(send("check_in", { now: vn(TUE, "09:05"), alreadyReminded: true }), false, "đã nhắc hôm nay");
});

test("AC1 / AC3 / AC4 — nhắc Check out", () => {
  const inAt = vn(TUE, "08:50");
  assert.equal(send("check_out", { now: vn(TUE, "17:30"), today: { checkInAt: inAt, checkOutAt: null } }), false, "17:30 chưa tới giờ");
  assert.equal(send("check_out", { now: vn(TUE, "18:00"), today: { checkInAt: inAt, checkOutAt: null } }), true, "A đã vào, chưa ra");
  assert.equal(send("check_out", { now: vn(TUE, "18:00"), today: { checkInAt: inAt, checkOutAt: vn(TUE, "17:30") } }), false, "B ra lúc 17:30");
  assert.equal(send("check_out", { now: vn(TUE, "18:00"), today: null }), false, "C không check in");
  assert.equal(send("check_out", { now: vn(TUE, "23:00"), today: { checkInAt: inAt, checkOutAt: null } }), true, "quét muộn vẫn gửi");
  assert.equal(send("check_out", { now: vn(TUE, "18:01"), today: { checkInAt: inAt, checkOutAt: null }, alreadyReminded: true }), false, "đã nhắc");
});

test("AC7 — ngày nghỉ và ngày lễ: không ai nhận", () => {
  const inOnly = { checkInAt: vn(SAT, "09:30"), checkOutAt: null };
  assert.equal(send("check_in", { now: vn(SAT, "09:00") }), false);
  assert.equal(send("check_out", { now: vn(SAT, "18:00"), today: inOnly }), false);
  assert.equal(send("check_in", { now: vn(SUN, "09:00") }), false);
  assert.equal(send("check_in", { now: vn(TUE, "09:00"), isConfirmedHoliday: true }), false);
  assert.equal(send("check_out", { now: vn(TUE, "18:00"), isConfirmedHoliday: true, today: inOnly }), false);
});

test("AC10 — tài khoản khoá / Agent không nhận", () => {
  assert.equal(send("check_in", { user: { ...staff, locked: true } }), false);
  assert.equal(send("check_in", { user: { ...staff, role: "SYSTEM" } }), false);
});

test("thông báo: nhóm Nhắc hạn, đẩy điện thoại, link Chấm công, chữ vi/en", () => {
  for (const kind of ["check_in", "check_out"] as const) {
    assert.equal(notificationGroupOf(ATTENDANCE_REMINDER_TYPE[kind]), "due");
    assert.equal(isWebPushNotificationType(ATTENDANCE_REMINDER_TYPE[kind]), true);
  }
  assert.equal(ATTENDANCE_REMINDER_LINK, "/attendance");
  assert.deepEqual(attendanceReminderNotification("check_in", "vi"), { title: "Nhắc Check in", message: "9:00 rồi, nhớ Check in nhé" });
  assert.deepEqual(attendanceReminderNotification("check_out", null), { title: "Nhắc Check out", message: "Đã 18:00 — nhớ Check out trước khi về" });
  assert.equal(attendanceReminderNotification("check_in", "en").title, "Check-in reminder");
  assert.equal(attendanceReminderNotification("check_out", "en").title, "Check-out reminder");
});
