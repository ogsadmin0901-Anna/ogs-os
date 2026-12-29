import { dayOfWeek, vnInstant, vnToday, type Ymd } from "@/lib/calendar-time";
import type { AppLocale } from "@/i18n/locale";
import { ATTENDANCE_CHECK_IN_REMINDER_TYPE, ATTENDANCE_CHECK_OUT_REMINDER_TYPE } from "@/lib/notifications/notification-model";
import { isReviewUsername } from "@/lib/review-accounts";
import { isInternalAccount } from "@/lib/work-reminder-model";

// OGS-377 — nhắc Check in / Check out: luật THUẦN "ai được nhắc, lúc nào". Test: attendance-reminder-model.test.ts.
// Gửi: src/lib/attendance/attendance-reminder.ts (gọi trong lần quét nhắc nền — src/lib/work-item-reminder.ts).
//  - Giờ cố định cả công ty (giờ VN): Check in từ 09:00, Check out từ 18:00. Lần quét tới muộn vẫn gửi tới hết ngày (23:59 VN).
//  - Chỉ ngày làm việc: đúng thứ trong tuần của Cài đặt chấm công, trừ ngày lễ Đã xác nhận (bảng "Ngày nghỉ lễ").
//  - Check in: hôm nay chưa có giờ vào. Check out: hôm nay đã vào, chưa ra. Không xét nghỉ phép (chưa có dữ liệu theo ngày).
//  - Người nhận: tài khoản không khoá, không phải Agent / hệ thống (role SYSTEM), không phải tài khoản duyệt app.
//  - Mỗi loại tối đa 1 lần / người / ngày (bảng attendance_reminder, khoá (người, ngày, loại)).
//  - Thông báo nhóm "due" (Nhắc hạn — tắt được ở Hồ sơ), đẩy điện thoại theo cơ chế đang có, bấm mở /attendance.

export const ATTENDANCE_REMINDER_KINDS = ["check_in", "check_out"] as const;
export type AttendanceReminderKind = (typeof ATTENDANCE_REMINDER_KINDS)[number];

/** Phút trong ngày (giờ VN) bắt đầu gửi từng loại nhắc. */
export const ATTENDANCE_REMINDER_START_MIN: Readonly<Record<AttendanceReminderKind, number>> = Object.freeze({
  check_in: 9 * 60,
  check_out: 18 * 60,
});

/** Loại thông báo (nhóm "due") của từng loại nhắc. */
export const ATTENDANCE_REMINDER_TYPE: Readonly<Record<AttendanceReminderKind, string>> = Object.freeze({
  check_in: ATTENDANCE_CHECK_IN_REMINDER_TYPE,
  check_out: ATTENDANCE_CHECK_OUT_REMINDER_TYPE,
});

/** Bấm thông báo → trang Chấm công. */
export const ATTENDANCE_REMINDER_LINK = "/attendance";

/** Số người tối đa mỗi loại trong 1 lần quét (phần còn lại lần quét sau, ~1 phút). */
export const ATTENDANCE_REMINDER_BATCH = 200;

/** Thứ ISO (1 = T2 … 7 = CN) của ngày `day`. */
export function isoWeekdayOf(day: Ymd): number {
  const d = dayOfWeek(day);
  return d === 0 ? 7 : d;
}

/** Ngày làm việc: đúng thứ trong tuần của Cài đặt chấm công và không phải ngày lễ Đã xác nhận. */
export function isAttendanceWorkDay(day: Ymd, workWeekdays: readonly number[], isConfirmedHoliday: boolean): boolean {
  return !isConfirmedHoliday && workWeekdays.includes(isoWeekdayOf(day));
}

/** Ngày lễ có tính là ngày nghỉ không (chỉ Đã xác nhận). */
export const isConfirmedHolidayStatus = (status: string | null | undefined): boolean => status === "confirmed";

/** Thời điểm bắt đầu gửi loại nhắc `kind` của ngày `day`. */
export function attendanceReminderFrom(kind: AttendanceReminderKind, day: Ymd): Date {
  return vnInstant(day, ATTENDANCE_REMINDER_START_MIN[kind]);
}

/** Các loại nhắc đã tới giờ lúc `now` (chưa xét ngày làm việc) — trước 09:00 VN rỗng, lần quét khỏi đụng DB. */
export function attendanceKindsByTime(now: Date): AttendanceReminderKind[] {
  const today = vnToday(now);
  return ATTENDANCE_REMINDER_KINDS.filter((kind) => now.getTime() >= attendanceReminderFrom(kind, today).getTime());
}

/** Các loại nhắc cần quét lúc `now`: đã tới giờ và hôm nay (giờ VN) là ngày làm việc. */
export function attendanceRemindersDue(now: Date, calendar: { workWeekdays: readonly number[]; isConfirmedHoliday: boolean }): AttendanceReminderKind[] {
  if (!isAttendanceWorkDay(vnToday(now), calendar.workWeekdays, calendar.isConfirmedHoliday)) return [];
  return attendanceKindsByTime(now);
}

/** Dòng chấm công HÔM NAY của người (null = chưa check in). */
export interface TodayAttendanceLike {
  checkInAt: Date;
  checkOutAt: Date | null;
}

/** Theo chấm công hôm nay, người có cần loại nhắc này không. */
export function needsAttendanceReminder(kind: AttendanceReminderKind, today: TodayAttendanceLike | null | undefined): boolean {
  if (kind === "check_in") return !today;
  return !!today && !today.checkOutAt;
}

/** Tài khoản nhận nhắc chấm công: không khoá, không phải Agent / hệ thống, không phải tài khoản duyệt app. */
export function isAttendanceReminderRecipient(user: { role: string; locked: boolean; username: string | null }): boolean {
  return isInternalAccount({ role: user.role, locked: user.locked, isReview: isReviewUsername(user.username) });
}

export interface AttendanceReminderFacts {
  now: Date;
  workWeekdays: readonly number[];
  isConfirmedHoliday: boolean;
  user: { role: string; locked: boolean; username: string | null };
  /** Dòng chấm công hôm nay (null = chưa check in). */
  today: TodayAttendanceLike | null;
  /** Hôm nay đã nhắc loại này cho người chưa (đã có dòng attendance_reminder). */
  alreadyReminded: boolean;
}

/** Gộp đủ luật: người này có được nhắc loại `kind` lúc `now` không. */
export function shouldSendAttendanceReminder(kind: AttendanceReminderKind, f: AttendanceReminderFacts): boolean {
  return (
    !f.alreadyReminded &&
    attendanceRemindersDue(f.now, f).includes(kind) &&
    isAttendanceReminderRecipient(f.user) &&
    needsAttendanceReminder(kind, f.today)
  );
}

// i18n-ignore — chữ thông báo theo ngôn ngữ của người nhận (User.locale), lưu sẵn vào Chuông.
const TEXT: Readonly<Record<AppLocale, Readonly<Record<AttendanceReminderKind, { title: string; message: string }>>>> = {
  vi: {
    check_in: { title: "Nhắc Check in", message: "9:00 rồi, nhớ Check in nhé" },
    check_out: { title: "Nhắc Check out", message: "Đã 18:00 — nhớ Check out trước khi về" },
  },
  en: {
    check_in: { title: "Check-in reminder", message: "It's 9:00 — remember to Check in" },
    check_out: { title: "Check-out reminder", message: "It's 18:00 — remember to Check out before you leave" },
  },
};

/** Tiêu đề + nội dung Chuông theo ngôn ngữ người nhận (lạ / trống → tiếng Việt). */
export function attendanceReminderNotification(kind: AttendanceReminderKind, locale: string | null | undefined): { title: string; message: string } {
  return (locale === "en" ? TEXT.en : TEXT.vi)[kind];
}
