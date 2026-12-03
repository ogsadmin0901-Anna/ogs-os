import { DAY_MS, addDays, calendarWeekStart, dayOfWeek, isYmd, type Ymd } from "@/lib/calendar-time";

/**
 * Kỳ lịch: THÁNG "2026-10" · TUẦN ISO "2026-W43" (T2 → CN) · NGÀY "2026-10-22".
 * THUẦN (không I/O) — dùng cả client lẫn server. Mọi ngày là ngày lịch giờ VN (calendar-time.ts):
 * "hôm nay" phải lấy bằng vnToday(), không dùng new Date() theo múi giờ máy.
 * Ngày làm việc mặc định T2–T7, trừ ngày lễ (chưa có nguồn → để trống).
 */

export const MONTH_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const WEEK_KEY_RE = /^(\d{4})-W(\d{2})$/;

/** Thứ làm việc mặc định: T2 → T7. */
export const DEFAULT_WORK_DAYS = "1,2,3,4,5,6";

export interface WorkCalendar {
  /** Thứ làm việc: 0 = CN, 1 = T2 … 6 = T7. */
  workDays: ReadonlySet<number>;
  /** Ngày nghỉ (lễ / Tết) — chưa có nguồn dữ liệu, để trống. */
  holidays?: ReadonlySet<Ymd>;
}

/** "1,2,3,4,5,6" → lịch làm việc. Chuỗi rỗng / sai → mặc định T2–T7. */
export function parseWorkDays(raw: string | null | undefined, holidays?: ReadonlySet<Ymd>): WorkCalendar {
  const days = (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const set = new Set(days.length > 0 ? days : DEFAULT_WORK_DAYS.split(",").map(Number));
  return { workDays: set, holidays };
}

export function isWorkingDay(day: Ymd, cal: WorkCalendar): boolean {
  return cal.workDays.has(dayOfWeek(day)) && !cal.holidays?.has(day);
}

/** Các ngày [from..to] (tính cả 2 đầu). */
export function daysBetween(from: Ymd, to: Ymd): Ymd[] {
  const out: Ymd[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function workingDaysIn(days: readonly Ymd[], cal: WorkCalendar): Ymd[] {
  return days.filter((d) => isWorkingDay(d, cal));
}

// ==================== Tháng ====================

export function isMonthKey(value: unknown): value is string {
  return typeof value === "string" && MONTH_KEY_RE.test(value);
}

export function monthOf(day: Ymd): string {
  return day.slice(0, 7);
}

export function monthFirstDay(month: string): Ymd {
  return `${month}-01`;
}

export function monthLastDay(month: string): Ymd {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

export function monthDays(month: string): Ymd[] {
  return daysBetween(monthFirstDay(month), monthLastDay(month));
}

/** Lùi / tiến `delta` tháng. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** "2026-10" → "Tháng 10/2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `Tháng ${m}/${y}`;
}

// ==================== Tuần ISO (T2 → CN) ====================

function dayIndexInYear(day: Ymd): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / DAY_MS);
}

/** Tuần ISO chứa `day`: năm của tuần = năm của thứ Năm trong tuần. */
export function isoWeekKey(day: Ymd): string {
  const thursday = addDays(calendarWeekStart(day), 3);
  const week = Math.floor(dayIndexInYear(thursday) / 7) + 1;
  return `${thursday.slice(0, 4)}-W${String(week).padStart(2, "0")}`;
}

/** Thứ Hai của tuần ISO `key` (tuần 1 = tuần chứa ngày 4/1). */
export function isoWeekStart(key: string): Ymd {
  const match = WEEK_KEY_RE.exec(key);
  if (!match) throw new Error(`Tuần không hợp lệ: ${key}`);
  const week1 = calendarWeekStart(`${match[1]}-01-04`);
  return addDays(week1, (Number(match[2]) - 1) * 7);
}

/** Khoá tuần hợp lệ VÀ có thật (chặn 2026-W53 khi năm đó chỉ có 52 tuần). */
export function isWeekKey(value: unknown): value is string {
  if (typeof value !== "string" || !WEEK_KEY_RE.test(value)) return false;
  const week = Number(value.slice(6));
  if (week < 1 || week > 53) return false;
  return isoWeekKey(isoWeekStart(value)) === value;
}

export function isoWeekNumber(key: string): number {
  return Number(key.slice(6));
}

/** 7 ngày T2 → CN của tuần `key`. */
export function isoWeekDays(key: string): Ymd[] {
  const start = isoWeekStart(key);
  return daysBetween(start, addDays(start, 6));
}

/** Các tuần ISO giao với [from..to], theo thứ tự. */
export function weekKeysBetween(from: Ymd, to: Ymd): string[] {
  const out: string[] = [];
  for (let monday = calendarWeekStart(from); monday <= to; monday = addDays(monday, 7)) out.push(isoWeekKey(monday));
  return out;
}

/** "2026-10-19" → "19/10". */
export function dayMonthLabel(day: Ymd): string {
  const [, m, d] = day.split("-").map(Number);
  return `${d}/${m}`;
}

/** Nhãn ngắn của 1 đoạn ngày: "19–25/10" · khác tháng "27/10–2/11". */
export function rangeLabel(from: Ymd, to: Ymd): string {
  if (from === to) return dayMonthLabel(from);
  const [, m1, d1] = from.split("-").map(Number);
  const [, m2, d2] = to.split("-").map(Number);
  return m1 === m2 ? `${d1}–${d2}/${m2}` : `${d1}/${m1}–${d2}/${m2}`;
}

export { isYmd };
export type { Ymd };
