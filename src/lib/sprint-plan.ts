// Lập lịch "Tạo sprint hàng loạt" theo tháng / quý. Module thuần (client, server, node:test).
// Quy tắc: sprint thuộc tháng chứa NGÀY GIỮA của nó (30/11–5/12 → tháng 12), số thứ tự đánh lại từ 1 mỗi tháng.
// Ngày dạng "YYYY-MM-DD" (Ymd) — so sánh chuỗi được vì đúng thứ tự thời gian.

import { addDays, dayOfWeek, type Ymd } from "@/lib/calendar-time";
import { daysBetween, latestDatedSprint, nextSprintDates, sprintRange, sprintYmd, type SprintLike } from "@/lib/sprint-naming";

/** Trần số sprint mỗi lần tạo (server kiểm lại). */
export const BULK_SPRINT_MAX = 20;
export const MAX_EVERY_WEEKS = 4;
export const DEFAULT_SPRINT_PATTERN = "T.{tháng}-{số}";

export type PlanPeriodKind = "month" | "quarter";

export interface PlanPeriod {
  kind: PlanPeriodKind;
  year: number;
  /** 1–12 (dùng khi kind = "month"). */
  month: number;
  /** 1–4 (dùng khi kind = "quarter"). */
  quarter: number;
}

export interface SprintCadence {
  /** Thứ bắt đầu: 0 = CN, 1 = T2 … 6 = T7. */
  weekday: number;
  /** Số ngày của 1 sprint, tính cả 2 đầu (T2 → T7 = 6). */
  lengthDays: number;
  /** Lặp mỗi N tuần. */
  everyWeeks: number;
  /** Ngày bắt đầu của 1 sprint có sẵn — canh nhịp khi lặp > 1 tuần (nối đúng chuỗi sprint cũ). */
  anchor?: Ymd | null;
}

export interface PlannedSprint {
  name: string;
  startDate: Ymd;
  endDate: Ymd;
  /** Tháng / năm sprint thuộc về (theo ngày giữa). */
  year: number;
  month: number;
  /** Số thứ tự trong tháng, từ 1. */
  seq: number;
}

export interface PlanDefaults {
  period: PlanPeriod;
  cadence: SprintCadence;
  pattern: string;
}

export interface PlannedSprintCheck {
  /** Tên sprint đã có bị trùng ngày (null = không trùng). */
  overlapWith: string | null;
  /** Bắt đầu trước / trong sprint cuối đã có — mặc định không chọn (tránh tạo lại quá khứ khi chọn cả quý). */
  beforeLatest: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const ymdParts = (ymd: Ymd) => ymd.split("-").map(Number) as [number, number, number];
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Cadence đã kẹp về miền hợp lệ: lặp 1–4 tuần, dài 1 … 7×lặp ngày (sprint không chồng nhau). */
export function normalizeCadence(cadence: SprintCadence): SprintCadence {
  const everyWeeks = clamp(Math.round(cadence.everyWeeks) || 1, 1, MAX_EVERY_WEEKS);
  return {
    weekday: clamp(Math.round(cadence.weekday) || 0, 0, 6),
    lengthDays: clamp(Math.round(cadence.lengthDays) || 1, 1, everyWeeks * 7),
    everyWeeks,
    anchor: cadence.anchor ?? null,
  };
}

/** Khoảng ngày [from, to] của tháng / quý. */
export function periodRange(period: PlanPeriod): { from: Ymd; to: Ymd } {
  const firstMonth = period.kind === "quarter" ? (period.quarter - 1) * 3 + 1 : period.month;
  const lastMonth = period.kind === "quarter" ? firstMonth + 2 : firstMonth;
  const lastDay = new Date(Date.UTC(period.year, lastMonth, 0)).getUTCDate();
  return { from: `${period.year}-${pad2(firstMonth)}-01`, to: `${period.year}-${pad2(lastMonth)}-${pad2(lastDay)}` };
}

/** Tháng / quý / năm hợp lệ (năm 2000–2100 như date-only.ts). */
export function isValidPeriod(period: PlanPeriod): boolean {
  const { year, month, quarter } = period;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return false;
  return period.kind === "quarter"
    ? Number.isInteger(quarter) && quarter >= 1 && quarter <= 4
    : Number.isInteger(month) && month >= 1 && month <= 12;
}

const TOKEN_RE = /\{([^{}]+)\}/g;

/** Bỏ dấu + thường hoá tên token: "{Tháng}" / "{thang}" đều là "thang". */
const tokenKey = (raw: string) => raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Điền mẫu tên: {tháng} = 1–12, {số} = thứ tự trong tháng, {năm} = 4 chữ số, {quý} = 1–4. Token lạ giữ nguyên. */
export function formatSprintName(pattern: string, values: { year: number; month: number; seq: number }): string {
  const byToken: Record<string, string> = {
    thang: String(values.month),
    so: String(values.seq),
    nam: String(values.year),
    quy: String(Math.ceil(values.month / 3)),
  };
  return pattern
    .normalize("NFC")
    .replace(TOKEN_RE, (whole, raw: string) => byToken[tokenKey(raw)] ?? whole)
    .trim();
}

/** Ngày đầu tiên ≥ `from` rơi đúng thứ `weekday`. */
function firstWeekdayOnOrAfter(from: Ymd, weekday: number): Ymd {
  return addDays(from, (weekday - dayOfWeek(from) + 7) % 7);
}

/** Danh sách sprint của tháng / quý theo nhịp: mọi sprint có ngày giữa nằm trong khoảng; đánh số lại mỗi tháng. */
export function generateSprintPlan(period: PlanPeriod, rawCadence: SprintCadence, pattern: string): PlannedSprint[] {
  if (!isValidPeriod(period)) return [];
  const cadence = normalizeCadence(rawCadence);
  const midOffset = Math.floor((cadence.lengthDays - 1) / 2);
  const stepDays = cadence.everyWeeks * 7;
  const { from, to } = periodRange(period);

  // Sprint sớm nhất có ngày giữa ≥ from; lặp > 1 tuần → dời tới đúng nhịp của sprint mốc (anchor).
  let start = firstWeekdayOnOrAfter(addDays(from, -midOffset), cadence.weekday);
  if (cadence.everyWeeks > 1 && cadence.anchor && dayOfWeek(cadence.anchor) === cadence.weekday) {
    const phase = (((daysBetween(cadence.anchor, start) / 7) % cadence.everyWeeks) + cadence.everyWeeks) % cadence.everyWeeks;
    if (phase) start = addDays(start, (cadence.everyWeeks - phase) * 7);
  }

  const plan: PlannedSprint[] = [];
  for (; addDays(start, midOffset) <= to; start = addDays(start, stepDays)) {
    const [year, month] = ymdParts(addDays(start, midOffset));
    const prev = plan[plan.length - 1];
    const seq = prev && prev.year === year && prev.month === month ? prev.seq + 1 : 1;
    plan.push({
      name: formatSprintName(pattern, { year, month, seq }),
      startDate: start,
      endDate: addDays(start, cadence.lengthDays - 1),
      year,
      month,
      seq,
    });
  }
  return plan;
}

/** Đối chiếu 1 dòng kế hoạch với sprint đã có: trùng ngày (sprint chỉ có ngày bắt đầu = 1 ngày) / nằm trước sprint cuối. */
export function checkPlannedSprint(row: { startDate: Ymd; endDate: Ymd }, existing: readonly SprintLike[]): PlannedSprintCheck {
  let overlapWith: string | null = null;
  let latestDay: Ymd | null = null;
  for (const sprint of existing) {
    const start = sprintYmd(sprint.startDate);
    if (!start) continue;
    const end = sprintYmd(sprint.endDate) ?? start;
    if (!latestDay || end > latestDay) latestDay = end;
    if (!overlapWith && start <= row.endDate && row.startDate <= end) overlapWith = sprint.name;
  }
  return { overlapWith, beforeLatest: latestDay !== null && row.startDate <= latestDay };
}

/**
 * Mặc định của hộp tạo hàng loạt. Có sprint đủ ngày → nhịp lấy theo sprint cuối (thứ bắt đầu + số ngày) và kỳ = tháng
 * chứa sprint KẾ TIẾP (tháng của sprint cuối còn chỗ thì vẫn là tháng đó — không bỏ sót tuần giáp tháng); kỳ đó đã qua
 * → tháng hiện tại. Chưa có → T2 → T7 hằng tuần, tháng hiện tại.
 */
export function defaultPlanSettings(sprints: readonly SprintLike[], today: Ymd): PlanDefaults {
  const dated = latestDatedSprint(sprints);
  const range = dated ? sprintRange(dated) : null;
  let cadence: SprintCadence = { weekday: 1, lengthDays: 6, everyWeeks: 1, anchor: null };
  let target = today;
  if (range) {
    const lengthDays = Math.max(0, daysBetween(range.startDate, range.endDate)) + 1;
    cadence = normalizeCadence({
      weekday: dayOfWeek(range.startDate),
      lengthDays,
      everyWeeks: Math.ceil(lengthDays / 7),
      anchor: range.startDate,
    });
    const next = nextSprintDates(range.startDate, range.endDate);
    const nextMid = addDays(next.startDate, Math.floor((cadence.lengthDays - 1) / 2));
    if (nextMid.slice(0, 7) > today.slice(0, 7)) target = nextMid;
  }
  const [year, month] = ymdParts(target);
  return {
    period: { kind: "month", year, month, quarter: Math.ceil(month / 3) },
    cadence,
    pattern: DEFAULT_SPRINT_PATTERN,
  };
}
