import type { AppLocale } from "@/i18n/locale";
import { VN_WEEKDAY_LONG, addDays, calendarWeekStart, dayOfWeek, weekdayLong, type Ymd } from "@/lib/calendar-time";

// Ngày / khoảng ngày cho tab Calendar (xem theo TUẦN, chạy theo sprint) + lịch tháng nhỏ ở sidebar.
// Hàm thuần trên chuỗi "YYYY-MM-DD" (giờ VN đã quy về ngày lịch ở src/lib/calendar-time.ts) → dễ test.

/** Lịch tháng nhỏ luôn 6 hàng × 7 ngày (T2 → CN) như Google Calendar. */
const MONTH_GRID_DAYS = 42;

export interface DayRange {
  /** Ngày đầu (tính cả). */
  from: Ymd;
  /** Ngày cuối (tính cả). */
  to: Ymd;
}

function parts(ymd: Ymd): [number, number, number] {
  const [y, m, d] = ymd.split("-").map(Number);
  return [y, m, d];
}

function toYmd(year: number, month: number, day: number): Ymd {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Số ngày của tháng `month` (1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Ngày 1 của tháng chứa `ymd`. */
export function monthStart(ymd: Ymd): Ymd {
  const [y, m] = parts(ymd);
  return toYmd(y, m, 1);
}

/** Cộng `months` tháng, giữ ngày trong tháng (31/1 + 1 tháng → 28 hoặc 29/2). */
export function addMonths(ymd: Ymd, months: number): Ymd {
  const [y, m, d] = parts(ymd);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return toYmd(year, month, Math.min(d, daysInMonth(year, month)));
}

/** Cùng tháng (và năm). */
export function isSameMonth(a: Ymd, b: Ymd): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/** 42 ngày của lưới tháng chứa `ymd` (bắt đầu từ thứ Hai của tuần chứa ngày 1). */
export function monthGridDays(ymd: Ymd): Ymd[] {
  const start = calendarWeekStart(monthStart(ymd));
  return Array.from({ length: MONTH_GRID_DAYS }, (_, i) => addDays(start, i));
}

/** Tuần T2 → CN chứa `date`. */
export function weekRange(date: Ymd): DayRange {
  const from = calendarWeekStart(date);
  return { from, to: addDays(from, 6) };
}

/** Khoảng `inner` nằm trọn trong `outer`. */
export function rangeContains(outer: DayRange, inner: DayRange): boolean {
  return outer.from <= inner.from && inner.to <= outer.to;
}

/** Ngày `day` thuộc khoảng (tính cả 2 đầu). */
export function inRange(day: Ymd, range: DayRange): boolean {
  return day >= range.from && day <= range.to;
}

/** Số ngày chung của 2 khoảng (0 = không giao). */
export function overlapDays(a: DayRange, b: DayRange): number {
  const from = a.from > b.from ? a.from : b.from;
  const to = a.to < b.to ? a.to : b.to;
  if (from > to) return 0;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

const EN_MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const EN_MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "Tháng 10, 2026" · EN "October 2026". */
export function formatMonthTitle(ymd: Ymd, locale: AppLocale = "vi"): string {
  const [y, m] = parts(ymd);
  return locale === "en" ? `${EN_MONTH_LONG[m - 1]} ${y}` : `Tháng ${m}, ${y}`;
}

/** "Thứ 2, 19 tháng 10, 2026" · EN "Monday, October 19, 2026". */
export function formatLongDate(ymd: Ymd, locale: AppLocale = "vi"): string {
  const [y, m, d] = parts(ymd);
  if (locale === "en") return `${weekdayLong(dayOfWeek(ymd), "en")}, ${EN_MONTH_LONG[m - 1]} ${d}, ${y}`;
  return `${VN_WEEKDAY_LONG[dayOfWeek(ymd)]}, ${d} tháng ${m}, ${y}`;
}

/**
 * Tiêu đề tuần kiểu Google: "Tháng 10, 2026" · vắt 2 tháng "Tháng 9 – 10, 2026" · vắt 2 năm "Tháng 12, 2025 – 1, 2026".
 * EN: "October 2026" · "Sep – Oct 2026" · "Dec 2025 – Jan 2026".
 */
export function formatWeekHeading(date: Ymd, locale: AppLocale = "vi"): string {
  const { from, to } = weekRange(date);
  const [y1, m1] = parts(from);
  const [y2, m2] = parts(to);
  if (locale === "en") {
    if (y1 !== y2) return `${EN_MONTH_SHORT[m1 - 1]} ${y1} – ${EN_MONTH_SHORT[m2 - 1]} ${y2}`;
    if (m1 !== m2) return `${EN_MONTH_SHORT[m1 - 1]} – ${EN_MONTH_SHORT[m2 - 1]} ${y2}`;
    return `${EN_MONTH_LONG[m1 - 1]} ${y1}`;
  }
  if (y1 !== y2) return `Tháng ${m1}, ${y1} – ${m2}, ${y2}`;
  if (m1 !== m2) return `Tháng ${m1} – ${m2}, ${y2}`;
  return `Tháng ${m1}, ${y1}`;
}

/** Tiêu đề tuần ngắn cho màn hẹp: "Th10, 2026" · "Th9 – 10, 2026" · EN "Oct 2026" · "Sep – Oct 2026". */
export function formatWeekHeadingShort(date: Ymd, locale: AppLocale = "vi"): string {
  const { from, to } = weekRange(date);
  const [, m1] = parts(from);
  const [y2, m2] = parts(to);
  if (locale === "en") return m1 === m2 ? `${EN_MONTH_SHORT[m2 - 1]} ${y2}` : `${EN_MONTH_SHORT[m1 - 1]} – ${EN_MONTH_SHORT[m2 - 1]} ${y2}`;
  return m1 === m2 ? `Th${m2}, ${y2}` : `Th${m1} – ${m2}, ${y2}`;
}
