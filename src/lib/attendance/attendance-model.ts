import { vnDateOnly, vnParts, vnTimeString } from "@/lib/vn-time";

// Chấm công V6.3 (OGS-194) — luật THUẦN Check IN / Check OUT, tháng xem lịch sử, dữ liệu trả về của API. Test: attendance-model.test.ts.
//  - 1 người 1 dòng mỗi ngày công; ngày công = ngày lịch giờ VN 00:00–23:59 (src/lib/vn-time.ts — work_date lưu UTC-midnight của ngày VN).
//  - Giờ IN / OUT lấy theo giờ máy chủ, KHÔNG nhận giờ / vị trí từ client.
//  - Bấm IN / OUT lần 2 → báo đã chấm, không ghi đè. Chưa IN thì không OUT. Qua 0h: ngày cũ chưa OUT giữ trống, không OUT bù.
//  - Ngày nghỉ, CN, ngày lễ vẫn cho chấm. Không đánh dấu về sớm.
//  - Vào trễ (OGS-193): IN muộn hơn giờ vào ca + ngưỡng (mặc định 09:00 + 30 phút, cấu hình bằng biến môi trường máy chủ) → 1 lần / ngày
//    công. Áp mọi ngày có IN (chưa có lịch ca). Lịch sử chấm công và thẻ "Vào trễ trong kỳ" của báo cáo dùng chung isLateCheckIn.

/** Trạng thái hôm nay: chưa chấm · đã IN · đã đủ IN + OUT. */
export type AttendanceState = "none" | "in" | "done";

/** Mã lỗi API (chữ hiển thị theo mã ở messages/*.json — components.attendance.error). */
export type AttendanceErrorCode = "already_checked_in" | "already_checked_out" | "not_checked_in";

/** Dòng chấm công tối thiểu để tính luật. */
export interface AttendanceRowLike {
  workDate: Date;
  checkInAt: Date;
  checkOutAt: Date | null;
}

export class AttendanceError extends Error {
  /** Lỗi trạng thái (đã chấm / chưa IN) → 409 Conflict. */
  readonly httpStatus = 409;
  constructor(readonly code: AttendanceErrorCode) {
    super(code);
  }
}

export function attendanceStateOf(row: Pick<AttendanceRowLike, "checkOutAt"> | null | undefined): AttendanceState {
  if (!row) return "none";
  return row.checkOutAt ? "done" : "in";
}

export type AttendanceDecision = { ok: true } | { ok: false; error: AttendanceErrorCode };

/** Check IN được khi hôm nay chưa có dòng. Đã IN / đã đủ → "already_checked_in" (giờ IN giữ nguyên). */
export function decideCheckIn(today: Pick<AttendanceRowLike, "checkOutAt"> | null): AttendanceDecision {
  return attendanceStateOf(today) === "none" ? { ok: true } : { ok: false, error: "already_checked_in" };
}

/** Check OUT được khi hôm nay đã IN mà chưa OUT. Chưa IN → "not_checked_in"; đã OUT → "already_checked_out". */
export function decideCheckOut(today: Pick<AttendanceRowLike, "checkOutAt"> | null): AttendanceDecision {
  const state = attendanceStateOf(today);
  if (state === "in") return { ok: true };
  return { ok: false, error: state === "none" ? "not_checked_in" : "already_checked_out" };
}

/** Nút nào bấm được (nút còn lại làm mờ — spec mục 7). */
export function attendanceButtons(state: AttendanceState): { checkIn: boolean; checkOut: boolean } {
  return { checkIn: state === "none", checkOut: state === "in" };
}

/** Ngày công (UTC-midnight của ngày lịch VN) tại thời điểm máy chủ `now`. */
export function workDateOf(now: Date): Date {
  return vnDateOnly(now);
}

// ---------- Tháng ----------

export interface YearMonth {
  year: number;
  /** 1-12 */
  month: number;
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

export function currentVnMonth(now: Date): YearMonth {
  const p = vnParts(now);
  return { year: p.year, month: p.month };
}

/** ?month=YYYY-MM → tháng; trống → tháng này (giờ VN); sai dạng / ngoài 2000–2100 → null (API trả 422). */
export function parseMonthParam(raw: string | null | undefined, now: Date): YearMonth | null {
  if (raw === null || raw === undefined || raw.trim() === "") return currentVnMonth(now);
  const m = MONTH_RE.exec(raw.trim());
  if (!m) return null;
  const year = Number(m[1]);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return { year, month: Number(m[2]) };
}

export function monthKey(ym: YearMonth): string {
  return `${ym.year}-${String(ym.month).padStart(2, "0")}`;
}

export function shiftMonth(ym: YearMonth, delta: number): YearMonth {
  const idx = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

export function compareMonth(a: YearMonth, b: YearMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** Khoảng work_date của 1 tháng: [đầu tháng, đầu tháng sau) — UTC-midnight ngày lịch VN. */
export function monthBounds(ym: YearMonth): { gte: Date; lt: Date } {
  return { gte: new Date(Date.UTC(ym.year, ym.month - 1, 1)), lt: new Date(Date.UTC(ym.year, ym.month, 1)) };
}

// ---------- Giờ ----------

/** Tổng giờ (phút) = OUT − IN, chỉ khi có đủ IN và OUT; không trừ nghỉ trưa (spec mục 12). */
export function workedMinutes(checkInAt: Date | null, checkOutAt: Date | null): number | null {
  if (!checkInAt || !checkOutAt) return null;
  return Math.max(0, Math.floor((checkOutAt.getTime() - checkInAt.getTime()) / 60_000));
}

/** "YYYY-MM-DD" của work_date (UTC-midnight). */
export function ymdOf(workDate: Date): string {
  return workDate.toISOString().slice(0, 10);
}

/** Giờ "HH:MM" theo giờ VN của chuỗi ISO; null → null. */
export function vnClock(iso: string | null): string | null {
  return iso ? vnTimeString(new Date(iso)) : null;
}

/** Số ms từ `now` tới 00:00 giờ VN của ngày kế tiếp — màn hình tải lại lúc sang ngày mới (ngày mới bắt đầu ở Chưa chấm). */
export function msUntilNextVnDay(now: Date): number {
  const p = vnParts(now);
  const nextMidnightUtc = Date.UTC(p.year, p.month - 1, p.day + 1) - 7 * 60 * 60 * 1000;
  return nextMidnightUtc - now.getTime();
}

/** Tách phút thành giờ + phút (hiển thị tổng giờ). */
export function splitMinutes(total: number): { hours: number; minutes: number } {
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

// ---------- Vào trễ (OGS-193) ----------

/** Giờ vào ca + ngưỡng vào trễ (phút). */
export interface LateConfig {
  /** Giờ vào ca, phút tính từ 00:00 giờ VN. */
  shiftStartMin: number;
  /** IN muộn hơn giờ vào ca quá số phút này mới tính vào trễ. */
  graceMinutes: number;
}

/** Số mặc định DUY NHẤT của luật vào trễ (Anna 23/12): vào ca 09:00, ngưỡng 30 phút → IN sau 09:30 là vào trễ. */
export const DEFAULT_LATE_CONFIG: LateConfig = Object.freeze({ shiftStartMin: 9 * 60, graceMinutes: 30 });

/** Biến môi trường máy chủ đọc cấu hình vào trễ. */
export const LATE_CONFIG_ENV = { shiftStart: "ATTENDANCE_SHIFT_START", graceMinutes: "ATTENDANCE_LATE_GRACE_MINUTES" } as const;

const MINUTES_PER_DAY = 24 * 60;
const SHIFT_START_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const GRACE_RE = /^\d{1,4}$/;

/** "HH:mm" (giờ 0–23) → phút trong ngày; sai dạng / trống → null. */
export function parseShiftStart(raw: string | null | undefined): number | null {
  const m = SHIFT_START_RE.exec((raw ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Số phút ngưỡng (số nguyên 0 tới hết ngày); sai dạng / trống → null. */
export function parseGraceMinutes(raw: string | null | undefined): number | null {
  const v = (raw ?? "").trim();
  if (!GRACE_RE.test(v)) return null;
  const n = Number(v);
  return n < MINUTES_PER_DAY ? n : null;
}

/** Cấu hình vào trễ từ biến môi trường; từng biến thiếu / sai thì lấy số mặc định của biến đó. */
export function lateConfigFromEnv(env: Readonly<Record<string, string | undefined>>): LateConfig {
  return {
    shiftStartMin: parseShiftStart(env[LATE_CONFIG_ENV.shiftStart]) ?? DEFAULT_LATE_CONFIG.shiftStartMin,
    graceMinutes: parseGraceMinutes(env[LATE_CONFIG_ENV.graceMinutes]) ?? DEFAULT_LATE_CONFIG.graceMinutes,
  };
}

/**
 * Check IN có phải vào trễ không: giờ IN (giờ VN, so theo phút như giờ hiện trên màn — bỏ giây) muộn hơn giờ vào ca + ngưỡng.
 * Mặc định: 09:30 không trễ, 09:31 trễ. Mỗi ngày công chỉ có 1 IN nên tối đa 1 lần / ngày.
 */
export function isLateCheckIn(checkInAt: Date, config: LateConfig): boolean {
  const p = vnParts(checkInAt);
  return p.hour * 60 + p.minute > config.shiftStartMin + config.graceMinutes;
}

/** Số lần vào trễ trong các dòng chấm công (mỗi dòng = 1 ngày công của 1 người). */
export function countLateCheckIns(rows: readonly { checkInAt: Date }[], config: LateConfig): number {
  return rows.reduce((n, r) => n + (isLateCheckIn(r.checkInAt, config) ? 1 : 0), 0);
}

// ---------- Dữ liệu API (snake_case — dùng chung web + App) ----------

export interface AttendanceDayApi {
  work_date: string;
  check_in_at: string;
  check_out_at: string | null;
  /** Phút; null khi chưa OUT. */
  worked_minutes: number | null;
  /** Vào trễ theo giờ vào ca + ngưỡng của máy chủ (OGS-193). */
  late: boolean;
}

export interface AttendanceTodayApi {
  work_date: string;
  state: AttendanceState;
  check_in_at: string | null;
  check_out_at: string | null;
  worked_minutes: number | null;
}

export interface AttendanceMeApi {
  /** Giờ máy chủ lúc trả lời (ISO). */
  now: string;
  today: AttendanceTodayApi;
  /** "YYYY-MM". */
  month: string;
  /** Dòng trong tháng của chính người gọi, ngày mới nhất trước. */
  items: AttendanceDayApi[];
}

export function toAttendanceDayApi(row: AttendanceRowLike, lateConfig: LateConfig): AttendanceDayApi {
  return {
    work_date: ymdOf(row.workDate),
    check_in_at: row.checkInAt.toISOString(),
    check_out_at: row.checkOutAt ? row.checkOutAt.toISOString() : null,
    worked_minutes: workedMinutes(row.checkInAt, row.checkOutAt),
    late: isLateCheckIn(row.checkInAt, lateConfig),
  };
}

/** Khối hôm nay: luôn có ngày + trạng thái; chưa chấm thì giờ IN / OUT null. */
export function toAttendanceTodayApi(row: AttendanceRowLike | null, now: Date): AttendanceTodayApi {
  return {
    work_date: ymdOf(workDateOf(now)),
    state: attendanceStateOf(row),
    check_in_at: row ? row.checkInAt.toISOString() : null,
    check_out_at: row?.checkOutAt ? row.checkOutAt.toISOString() : null,
    worked_minutes: row ? workedMinutes(row.checkInAt, row.checkOutAt) : null,
  };
}

/** Mã lỗi hợp lệ từ thân lỗi API (mã lạ → null: màn hiện lỗi chung). */
export function attendanceErrorCodeOf(value: unknown): AttendanceErrorCode | null {
  return value === "already_checked_in" || value === "already_checked_out" || value === "not_checked_in" ? value : null;
}
