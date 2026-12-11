// Lịch tuần (tab Calendar của space). MỌI phép tính ngày / giờ theo GIỜ VIỆT NAM (Asia/Ho_Chi_Minh,
// UTC+7, không có DST): server (prod chạy UTC) và trình duyệt cho CÙNG kết quả → không lệch hydrate,
// không lệch tuần khi máy người xem đặt múi giờ khác. Ngày lịch dạng "YYYY-MM-DD" (Ymd).
// Quy tắc block: nằm trong MỘT ngày (giờ VN) — bắt đầu ≥ 00:00, kết thúc ≤ 24:00 cùng ngày; tối thiểu 15 phút.

import type { AppLocale } from "@/i18n/locale";
export type Ymd = string;

export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const MINUTES_PER_DAY = 24 * 60;
export const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** Bước kéo / chọn giờ trên lưới. */
export const SNAP_MINUTES = 15;
/** Block ngắn nhất. */
export const MIN_BLOCK_MINUTES = 15;
/** Thời lượng mặc định khi bấm 1 ô trống / kéo 1 việc vào lịch không có ước lượng. */
export const DEFAULT_BLOCK_MINUTES = 60;

export const VN_WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;
export const VN_WEEKDAY_LONG = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"] as const;
const EN_WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const EN_WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const EN_MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Thứ ngắn theo ngôn ngữ giao diện (OGS-73): VI "T2" · EN "Mon" (0 = CN). */
export function weekdayShort(index: number, locale: AppLocale = "vi"): string {
  return (locale === "en" ? EN_WEEKDAY_SHORT : VN_WEEKDAY_SHORT)[index] ?? "";
}

/** Thứ đầy đủ: VI "Thứ 2" · EN "Monday" (0 = CN). */
export function weekdayLong(index: number, locale: AppLocale = "vi"): string {
  return (locale === "en" ? EN_WEEKDAY_LONG : VN_WEEKDAY_LONG)[index] ?? "";
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" hợp lệ và là ngày có thật (chặn 2026-02-30). */
export function isYmd(value: unknown): value is Ymd {
  if (typeof value !== "string") return false;
  const match = YMD_RE.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function utcMidnight(ymd: Ymd): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toYmd(utcDate: Date): Ymd {
  return utcDate.toISOString().slice(0, 10);
}

export function addDays(ymd: Ymd, days: number): Ymd {
  return toYmd(new Date(utcMidnight(ymd).getTime() + days * DAY_MS));
}

/** 0 = CN, 1 = T2 … 6 = T7. */
export function dayOfWeek(ymd: Ymd): number {
  return utcMidnight(ymd).getUTCDay();
}

/** Thứ Hai đầu tuần (tuần T2 → CN) chứa ngày `ymd`. */
export function calendarWeekStart(ymd: Ymd): Ymd {
  const dow = dayOfWeek(ymd);
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}

/** 7 ngày T2 → CN của tuần bắt đầu `weekStart`. */
export function weekDays(weekStart: Ymd): Ymd[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** Ngày lịch VN của một thời điểm. */
export function vnYmd(instant: Date): Ymd {
  return toYmd(new Date(instant.getTime() + VN_OFFSET_MS));
}

/** Hôm nay theo giờ VN. */
export function vnToday(now: Date = new Date()): Ymd {
  return vnYmd(now);
}

/** Phút trong ngày (0–1439) theo đồng hồ VN của một thời điểm. */
export function vnMinuteOfDay(instant: Date): number {
  const vn = new Date(instant.getTime() + VN_OFFSET_MS);
  return vn.getUTCHours() * 60 + vn.getUTCMinutes();
}

/** Thời điểm = ngày `ymd` lúc 00:00 giờ VN + `minutes` phút (minutes = 1440 → 00:00 hôm sau = "24:00"). */
export function vnInstant(ymd: Ymd, minutes: number): Date {
  return new Date(utcMidnight(ymd).getTime() - VN_OFFSET_MS + minutes * MINUTE_MS);
}

/** Khoảng truy vấn của tuần: [T2 00:00, T2 tuần sau 00:00) giờ VN. */
export function weekRange(weekStart: Ymd): { from: Date; to: Date } {
  return { from: vnInstant(weekStart, 0), to: vnInstant(addDays(weekStart, 7), 0) };
}

/** Ngày (VN) + phút bắt đầu / kết thúc của một block — kết thúc đúng 00:00 hôm sau → 1440 cùng ngày. */
export function blockSpan(startAt: Date, endAt: Date): { day: Ymd; startMin: number; endMin: number } {
  const day = vnYmd(startAt);
  const startMin = vnMinuteOfDay(startAt);
  const endMin = Math.round((endAt.getTime() - vnInstant(day, 0).getTime()) / MINUTE_MS);
  return { day, startMin, endMin };
}

/** Block hợp lệ: ≥ 15 phút, nằm trọn trong 1 ngày giờ VN (kết thúc muộn nhất 24:00). */
export function isValidBlockRange(startAt: Date, endAt: Date): boolean {
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) return false;
  const { startMin, endMin } = blockSpan(startAt, endAt);
  return endMin - startMin >= MIN_BLOCK_MINUTES && endMin <= MINUTES_PER_DAY;
}

/** Làm tròn về bội số `step` phút gần nhất. */
export function snapMinutes(minutes: number, step = SNAP_MINUTES): number {
  return Math.round(minutes / step) * step;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 570 → "09:30"; 1440 → "24:00" (giờ kết thúc cuối ngày). */
export function formatMinutes(minutes: number): string {
  if (minutes === MINUTES_PER_DAY) return "24:00";
  const m = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** 45 → "45 phút" · 60 → "1 giờ" · 90 → "1 giờ 30 phút". */
export function formatDuration(minutes: number, locale: AppLocale = "vi"): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (locale === "en") return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  if (h === 0) return `${m} phút`;
  return m === 0 ? `${h} giờ` : `${h} giờ ${m} phút`;
}

/** "2026-10-14" → "14/10". */
export function formatDayMonth(ymd: Ymd, locale: AppLocale = "vi"): string {
  const [, m, d] = ymd.split("-").map(Number);
  if (locale === "en") return `${EN_MONTH_SHORT[m - 1]} ${d}`;
  return `${d}/${m}`;
}

/** Tiêu đề tuần: "13 – 19 tháng 10, 2026" · khác tháng "27/10 – 2/11/2026" · khác năm "29/12/2025 – 4/1/2026". */
export function formatWeekTitle(weekStart: Ymd, locale: AppLocale = "vi"): string {
  const end = addDays(weekStart, 6);
  const [y1, m1, d1] = weekStart.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  if (locale === "en") {
    // "Oct 13 – 19, 2026" · "Oct 27 – Nov 2, 2026" · "Dec 29, 2025 – Jan 4, 2026"
    const mon = (m: number) => EN_MONTH_SHORT[m - 1];
    if (y1 !== y2) return `${mon(m1)} ${d1}, ${y1} – ${mon(m2)} ${d2}, ${y2}`;
    if (m1 !== m2) return `${mon(m1)} ${d1} – ${mon(m2)} ${d2}, ${y2}`;
    return `${mon(m1)} ${d1} – ${d2}, ${y1}`;
  }
  if (y1 !== y2) return `${d1}/${m1}/${y1} – ${d2}/${m2}/${y2}`;
  if (m1 !== m2) return `${d1}/${m1} – ${d2}/${m2}/${y2}`;
  return `${d1} – ${d2} tháng ${m1}, ${y1}`;
}

/** (540, 630) → "09:00 – 10:30". */
export function formatMinuteRange(startMin: number, endMin: number): string {
  return `${formatMinutes(startMin)} – ${formatMinutes(endMin)}`;
}

/** "Thứ 3, 14/10 · 09:00 – 10:30". */
export function formatBlockRange(startAt: Date, endAt: Date, locale: AppLocale = "vi"): string {
  const { day, startMin, endMin } = blockSpan(startAt, endAt);
  return `${weekdayLong(dayOfWeek(day), locale)}, ${formatDayMonth(day, locale)} · ${formatMinuteRange(startMin, endMin)}`;
}
