// OGS-215 — lịch làm việc cho việc tự sinh theo kỳ (THUẦN — dùng chung server / client / test work-calendar-model.test.ts).
// Ngày nghỉ = thứ Bảy, Chủ nhật, ngày lễ trong bảng holiday. Ngày sale đôi (số ngày = số tháng: 1/1 … 12/12) vẫn làm, kể cả T7 / CN.
// Hạn theo mã: D (ngày sinh / ngày bắt đầu), FRI (thứ Sáu cùng tuần), M5 / M25 (ngày 5 / ngày 25 trong tháng, trùng ngày nghỉ thì dời —
// OGS-427 thêm M25), D-n / D+n.

import { addDays, dayOfWeek, isYmd, vnInstant, type Ymd } from "@/lib/calendar-time";

/** Ngày lễ dạng "YYYY-MM-DD" (đọc từ bảng holiday). */
export type HolidaySet = ReadonlySet<string>;

/**
 * Ngày sale đôi: số ngày = số tháng (1/1, 2/2 … 12/12). Anna có danh sách khác thì sửa đúng hằng số / hàm này.
 * Giữ dạng danh sách "MM-DD" để đổi nhanh.
 */
export const DOUBLE_SALE_DAYS: readonly string[] = ["01-01", "02-02", "03-03", "04-04", "05-05", "06-06", "07-07", "08-08", "09-09", "10-10", "11-11", "12-12"];

export function isDoubleSaleDay(ymd: Ymd): boolean {
  return DOUBLE_SALE_DAYS.includes(ymd.slice(5));
}

export function isWeekend(ymd: Ymd): boolean {
  const dow = dayOfWeek(ymd);
  return dow === 0 || dow === 6;
}

export function isHoliday(ymd: Ymd, holidays: HolidaySet): boolean {
  return holidays.has(ymd);
}

/** Ngày làm việc: không phải T7 / CN / ngày lễ — trừ ngày sale đôi (luôn làm). */
export function isWorkingDay(ymd: Ymd, holidays: HolidaySet): boolean {
  if (isDoubleSaleDay(ymd)) return true;
  return !isWeekend(ymd) && !isHoliday(ymd, holidays);
}

/** Chính ngày đó nếu là ngày làm việc, không thì ngày làm việc kế tiếp (tối đa 60 ngày — lịch lễ dài nhất cũng không quá). */
export function nextWorkingDay(ymd: Ymd, holidays: HolidaySet): Ymd {
  let day = ymd;
  for (let i = 0; i < 60 && !isWorkingDay(day, holidays); i++) day = addDays(day, 1);
  return day;
}

/** Thứ trong tuần kiểu ISO: 1 = T2 … 7 = CN. */
export function isoWeekday(ymd: Ymd): number {
  const dow = dayOfWeek(ymd);
  return dow === 0 ? 7 : dow;
}

/** Thứ Hai đầu tuần ISO chứa ngày. */
export function isoWeekStart(ymd: Ymd): Ymd {
  return addDays(ymd, 1 - isoWeekday(ymd));
}

/** Tuần ISO "YYYY-Www" (năm ISO theo thứ Năm của tuần). */
export function isoWeekKey(ymd: Ymd): string {
  const thursday = addDays(isoWeekStart(ymd), 3);
  const year = Number(thursday.slice(0, 4));
  const jan4 = `${year}-01-04`;
  const week1 = isoWeekStart(jan4);
  const days = Math.round((Date.parse(`${thursday}T00:00:00Z`) - Date.parse(`${week1}T00:00:00Z`)) / 86_400_000);
  const week = Math.floor(days / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Số ngày của tháng (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** "YYYY-MM-DD" từ năm / tháng / ngày (ngày lớn hơn số ngày của tháng → ngày cuối tháng). */
export function ymdOf(year: number, month: number, day: number): Ymd {
  const d = Math.min(Math.max(1, day), daysInMonth(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Số ngày giữa 2 ngày (b − a). */
export function diffDays(a: Ymd, b: Ymd): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ---------- Hạn theo mã ----------

export const DUE_CODES = ["D", "FRI", "M5", "M25", "D-n", "D+n"] as const;
export type DueCode = (typeof DUE_CODES)[number];

export function isDueCode(value: unknown): value is DueCode {
  return typeof value === "string" && (DUE_CODES as readonly string[]).includes(value);
}

/** Giờ hạn mặc định của mọi bước (Anna chốt 23/12 — sửa từng việc được). */
export const DEFAULT_DUE_TIME = "17:00";

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isDueTime(value: unknown): value is string {
  return typeof value === "string" && HHMM.test(value);
}

/** "HH:mm" → phút trong ngày; sai dạng → 17:00. */
export function dueTimeMinutes(value: string | null | undefined): number {
  const m = HHMM.exec(value ?? "") ?? HHMM.exec(DEFAULT_DUE_TIME)!;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Ngày hạn theo mã, tính từ ngày gốc `base` (ngày sinh của kỳ / ngày bắt đầu khi Áp mẫu):
 *  - D: chính ngày gốc; D-n / D+n: ngày gốc ∓ n (n = |offset|, dấu theo mã);
 *  - FRI: thứ Sáu cùng tuần (T2 → CN) với ngày gốc;
 *  - M5: ngày 5 của tháng chứa ngày gốc, trùng ngày nghỉ → ngày làm việc kế tiếp;
 *  - M25 (OGS-427): ngày 25 của tháng chứa ngày gốc, dời như M5.
 * Mã lạ / trống → ngày gốc + offset (như hạn "ngày bắt đầu + số ngày" của mẫu cũ).
 */
export function dueDateForCode(code: string | null | undefined, offset: number, base: Ymd, holidays: HolidaySet): Ymd {
  const n = Math.abs(Math.trunc(offset || 0));
  switch (code) {
    case "D":
      return base;
    case "D-n":
      return addDays(base, -n);
    case "D+n":
      return addDays(base, n);
    case "FRI":
      return addDays(isoWeekStart(base), 4);
    case "M5":
      return nextWorkingDay(`${base.slice(0, 8)}05`, holidays);
    case "M25":
      return nextWorkingDay(`${base.slice(0, 8)}25`, holidays);
    default:
      return addDays(base, Math.trunc(offset || 0));
  }
}

/** Thời điểm hạn: ngày hạn + giờ hạn (giờ VN). */
export function dueInstant(day: Ymd, dueTime: string | null | undefined): Date {
  return vnInstant(day, dueTimeMinutes(dueTime));
}

/** Tập ngày lễ từ các dòng bảng holiday (Date @db.Date → "YYYY-MM-DD"). */
export function holidaySetOf(rows: readonly { date: Date | string }[]): HolidaySet {
  const out = new Set<string>();
  for (const r of rows) {
    const ymd = typeof r.date === "string" ? r.date.slice(0, 10) : r.date.toISOString().slice(0, 10);
    if (isYmd(ymd)) out.add(ymd);
  }
  return out;
}
