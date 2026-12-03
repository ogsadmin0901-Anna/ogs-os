/**
 * Thang thời gian dùng chung (space-timeline + plan roadmap).
 * Trục CHÍNH luôn là THÁNG (day-accurate). Tuỳ chọn 1/2/3 tuần chỉ thêm các
 * đường chia tuần NẰM BÊN TRONG các tháng + cho phép click snap về đúng tuần đó.
 * Mọi vị trí (tháng, tuần, thanh epic) đều tính theo % ngày thật → khớp nhau.
 */

export type TimelineUnit = "month" | "1w" | "2w" | "3w";

export const TIMELINE_UNITS: { value: TimelineUnit; label: string }[] = [
  { value: "month", label: "Tháng" },
  { value: "1w", label: "1 tuần" },
  { value: "2w", label: "2 tuần" },
  { value: "3w", label: "3 tuần" },
];

const MS_DAY = 86400000;
const UNIT_DAYS: Record<Exclude<TimelineUnit, "month">, number> = { "1w": 7, "2w": 14, "3w": 21 };
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_DAY);
}
function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function addMonths(d: Date, m: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + m, 1);
}
/** Đầu tuần (Thứ Hai), 00:00 local. */
function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - dow);
  return x;
}

export interface TimelineScale {
  timelineStart: Date;
  timelineEnd: Date;
  /** Mốc đầu mỗi tháng (trục chính). */
  months: Date[];
  totalDays: number;
}

/** Trục tháng phủ [min..max] (đã pad ±). */
export function buildScale(min: Date, max: Date): TimelineScale {
  const timelineStart = addMonths(startOfMonth(min), -1);
  const timelineEnd = addMonths(startOfMonth(max), 3);
  const months: Date[] = [];
  let c = new Date(timelineStart);
  while (c < timelineEnd) {
    months.push(new Date(c));
    c = addMonths(c, 1);
  }
  return { timelineStart, timelineEnd, months, totalDays: diffDays(timelineStart, timelineEnd) };
}

export function monthLabel(d: Date): string {
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

/** Số tuần theo ISO-8601 (tuần bắt đầu Thứ Hai). */
export function isoWeek(d: Date): number {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (date.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  date.setUTCDate(date.getUTCDate() - dayNum + 3); // Thứ Năm cùng tuần
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * MS_DAY));
}

/** Nhãn 1 ô tuần: "W23 · 1/6 → 7/6" (start..end-1, vì end là mốc đầu tuần kế). */
export function weekRangeLabel(start: Date): string {
  const last = new Date(start.getTime() + 6 * MS_DAY);
  return `W${isoWeek(start)} · ${start.getDate()}/${start.getMonth() + 1} → ${last.getDate()}/${last.getMonth() + 1}`;
}

/** Mốc cuối của 1 cột tháng (đầu tháng kế) — để tính bề rộng cột tháng theo %. */
export function nextMonth(d: Date): Date {
  return addMonths(startOfMonth(d), 1);
}

/** % vị trí của 1 ngày trong timeline (0..100, đã kẹp). */
export function pctOf(d: Date, s: TimelineScale): number {
  if (s.totalDays <= 0) return 0;
  const p = (diffDays(s.timelineStart, d) / s.totalDays) * 100;
  return Math.max(0, Math.min(100, p));
}

/** Các mốc đầu sub-period (tuần) BÊN TRONG timeline — để vẽ đường chia tuần. [] nếu unit=month. */
export function subdivisionStarts(s: TimelineScale, unit: TimelineUnit): Date[] {
  if (unit === "month") return [];
  const span = UNIT_DAYS[unit];
  const out: Date[] = [];
  let c = startOfWeek(s.timelineStart);
  while (c < s.timelineEnd) {
    if (c.getTime() > s.timelineStart.getTime()) out.push(new Date(c));
    c = new Date(c.getTime() + span * MS_DAY);
  }
  return out;
}

/** Snap 1 ngày về period (tháng / khối tuần) chứa nó → [start, end]. */
export function snapToUnit(date: Date, s: TimelineScale, unit: TimelineUnit): { start: Date; end: Date } {
  if (unit === "month") {
    const ms = startOfMonth(date);
    return { start: ms, end: addMonths(ms, 1) };
  }
  const span = UNIT_DAYS[unit];
  const base = startOfWeek(s.timelineStart);
  const i = Math.floor((date.getTime() - base.getTime()) / (span * MS_DAY));
  const start = new Date(base.getTime() + i * span * MS_DAY);
  return { start, end: new Date(start.getTime() + span * MS_DAY) };
}

/** Bề rộng tối thiểu cả timeline (px). Chia tuần cần rộng hơn để ô tuần hiện đủ "W29 13/7 → 19/7". */
export function timelineMinWidth(s: TimelineScale, unit: TimelineUnit, leftW: number): number {
  const perMonth = unit === "month" ? 120 : unit === "1w" ? 280 : unit === "2w" ? 180 : 150;
  return Math.max(720, s.months.length * perMonth + leftW);
}
