import { DEFAULT_LATE_CONFIG, type LateConfig } from "@/lib/attendance/attendance-model";
import { selectableYears } from "@/lib/company-start";

// Quy tắc tính công (OGS-246, Anna chốt 24/12) — luật THUẦN, dùng chung máy chủ / màn hình / test (attendance-rules-model.test.ts).
//  - Cài đặt chấm công: 1 dòng cả công ty (bảng attendance_settings, id = 'company'). Chưa có dòng → giờ vào ca / phút trễ lấy từ biến môi
//    trường (lateConfigFromEnv), ngày làm việc T2–T6, phép năm 12 ngày.
//  - Công chuẩn tháng = số ngày làm việc trong tuần (mặc định T2–T6) trong tháng − ngày lễ ĐÃ XÁC NHẬN rơi vào các ngày đó. Lễ rơi vào
//    T7 / CN không trừ thêm. Lễ Chưa xác nhận không trừ.
//  - Công thực tế = số ngày làm việc (không phải lễ đã xác nhận) có Check IN; quên Check OUT vẫn 1 công. T7 / CN / lễ có Check IN không
//    tính (làm những ngày đó ghi qua phiếu OT). Ngày PC cơm = Công thực tế (G2). Không có nửa công (chỉ dùng khi có đơn nghỉ — chưa có).
//  - Phép năm: chỉ lưu, chưa dùng để tính. Cột Nghỉ phép / Nghỉ không phép vẫn "Chưa có".

/** Thứ kiểu ISO: 1 = T2 … 7 = CN. */
export const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const DEFAULT_WORK_WEEKDAYS: readonly number[] = Object.freeze([1, 2, 3, 4, 5]);
export const DEFAULT_ANNUAL_LEAVE_DAYS = 12;
/** Giờ ra ca mặc định (OGS-423): 18:00 — cùng giờ nhắc Check OUT (TASK-0480). */
export const DEFAULT_SHIFT_END_MIN = 18 * 60;
export const ANNUAL_LEAVE_MAX = 366;
export const GRACE_MINUTES_MAX = 24 * 60 - 1;
export const HOLIDAY_NAME_MAX = 120;
export const HOLIDAY_NOTE_MAX = 500;
export const HOLIDAY_YEAR_MIN = 2000;
export const HOLIDAY_YEAR_MAX = 2100;

export interface AttendanceSettings {
  /** Thứ làm việc trong tuần (ISO, tăng dần, không trùng, ít nhất 1). */
  workWeekdays: number[];
  /** Giờ vào ca, phút tính từ 00:00 giờ VN. */
  shiftStartMin: number;
  /** IN muộn hơn giờ vào ca quá số phút này là Vào trễ. */
  graceMinutes: number;
  /** Giờ ra ca (OGS-423), phút từ 00:00 giờ VN — OUT trước giờ này ở ngày làm việc là Về sớm. */
  shiftEndMin: number;
  /** Phép năm (ngày) — chỉ lưu. */
  annualLeaveDays: number;
}

/** Dòng bảng attendance_settings (null = chưa có dòng). */
export interface AttendanceSettingsRow {
  workWeekdays: number[];
  shiftStartMin: number;
  lateGraceMinutes: number;
  /** OGS-423 — bản đọc cũ không có cột → 18:00. */
  shiftEndMin?: number | null;
  annualLeaveDays: number;
}

/** Cài đặt đang dùng: có dòng → theo dòng; chưa có → giờ vào ca / phút trễ của biến môi trường (`envLate`), còn lại số mặc định. */
export function settingsOf(row: AttendanceSettingsRow | null | undefined, envLate: LateConfig = DEFAULT_LATE_CONFIG): AttendanceSettings {
  if (!row) {
    return {
      workWeekdays: [...DEFAULT_WORK_WEEKDAYS],
      shiftStartMin: envLate.shiftStartMin,
      graceMinutes: envLate.graceMinutes,
      shiftEndMin: DEFAULT_SHIFT_END_MIN,
      annualLeaveDays: DEFAULT_ANNUAL_LEAVE_DAYS,
    };
  }
  const days = normalizeWeekdays(row.workWeekdays);
  return {
    workWeekdays: days.length ? days : [...DEFAULT_WORK_WEEKDAYS],
    shiftStartMin: row.shiftStartMin,
    graceMinutes: row.lateGraceMinutes,
    shiftEndMin: row.shiftEndMin ?? DEFAULT_SHIFT_END_MIN,
    annualLeaveDays: row.annualLeaveDays,
  };
}

export function lateConfigOf(s: Pick<AttendanceSettings, "shiftStartMin" | "graceMinutes">): LateConfig {
  return { shiftStartMin: s.shiftStartMin, graceMinutes: s.graceMinutes };
}

/** Thứ ISO hợp lệ, tăng dần, bỏ trùng. */
export function normalizeWeekdays(values: readonly unknown[]): number[] {
  const set = new Set<number>();
  for (const v of values) {
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 7) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

// ---------- Câu báo ----------

export const RULES_MSG = {
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  weekdaysRequired: "Chọn ít nhất 1 ngày làm việc trong tuần",
  shiftStartInvalid: "Giờ vào ca không hợp lệ (dạng giờ:phút, vd 09:00)",
  shiftEndInvalid: "Giờ ra ca không hợp lệ (dạng giờ:phút, vd 18:00)",
  shiftEndNotAfterStart: "Giờ ra ca phải sau giờ vào ca",
  graceInvalid: "Số phút trễ cho phép phải là số nguyên từ 0 đến 1439",
  annualLeaveInvalid: "Số ngày phép năm phải là số nguyên từ 0 đến 366",
  holidayNameRequired: "Nhập tên ngày lễ",
  holidayNameTooLong: "Tên ngày lễ tối đa 120 ký tự",
  holidayDateInvalid: "Ngày không hợp lệ (dạng năm-tháng-ngày)",
  holidayDateRequired: "Ngày lễ Đã xác nhận phải có ngày",
  holidayStatusInvalid: "Chọn trạng thái: Đã xác nhận hoặc Chưa xác nhận",
  holidayYearInvalid: "Năm không hợp lệ",
  holidayNoteTooLong: "Ghi chú tối đa 500 ký tự",
  holidayDuplicate: "Ngày này đã có trong bảng ngày nghỉ lễ",
  holidayNotFound: "Không tìm thấy ngày nghỉ lễ, tải lại rồi thử lại",
} as const;

export type SettingsField = "workWeekdays" | "shiftStart" | "shiftEnd" | "graceMinutes" | "annualLeaveDays";
export type HolidayField = "date" | "name" | "status" | "note" | "year";

export type FieldParse<T, F extends string> = { ok: true; value: T } | { ok: false; field: F | null; message: string };

const SHIFT_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** "HH:mm" → phút; sai → null. */
export function parseShiftClock(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const m = SHIFT_RE.exec(raw.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function formatShiftClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

const intIn = (raw: unknown, min: number, max: number): number | null => {
  const v = typeof raw === "string" && raw.trim() !== "" ? Number(raw.trim()) : raw;
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
};

/**
 * Thân lưu cài đặt: { work_weekdays: number[], shift_start: "HH:mm", shift_end?: "HH:mm", late_grace_minutes, annual_leave_days }.
 * OGS-423: shift_end không gửi (bản App cũ) → shiftEndMin undefined = giữ giờ ra ca đang lưu.
 */
export function parseSettingsInput(body: unknown): FieldParse<Omit<AttendanceSettings, "shiftEndMin"> & { shiftEndMin?: number }, SettingsField> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: null, message: RULES_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const rawDays = Array.isArray(b.work_weekdays) ? b.work_weekdays : [];
  const workWeekdays = normalizeWeekdays(rawDays);
  if (workWeekdays.length === 0 || workWeekdays.length !== rawDays.length) return { ok: false, field: "workWeekdays", message: RULES_MSG.weekdaysRequired };
  const shiftStartMin = parseShiftClock(b.shift_start);
  if (shiftStartMin === null) return { ok: false, field: "shiftStart", message: RULES_MSG.shiftStartInvalid };
  let shiftEndMin: number | undefined;
  if (b.shift_end !== undefined && b.shift_end !== null) {
    const end = parseShiftClock(b.shift_end);
    if (end === null) return { ok: false, field: "shiftEnd", message: RULES_MSG.shiftEndInvalid };
    if (end <= shiftStartMin) return { ok: false, field: "shiftEnd", message: RULES_MSG.shiftEndNotAfterStart };
    shiftEndMin = end;
  }
  const graceMinutes = intIn(b.late_grace_minutes, 0, GRACE_MINUTES_MAX);
  if (graceMinutes === null) return { ok: false, field: "graceMinutes", message: RULES_MSG.graceInvalid };
  const annualLeaveDays = intIn(b.annual_leave_days, 0, ANNUAL_LEAVE_MAX);
  if (annualLeaveDays === null) return { ok: false, field: "annualLeaveDays", message: RULES_MSG.annualLeaveInvalid };
  return { ok: true, value: { workWeekdays, shiftStartMin, graceMinutes, annualLeaveDays, ...(shiftEndMin === undefined ? {} : { shiftEndMin }) } };
}

// ---------- Ngày nghỉ lễ ----------

export const HOLIDAY_STATUSES = ["confirmed", "unconfirmed"] as const;
export type HolidayStatus = (typeof HOLIDAY_STATUSES)[number];

export const isHolidayStatus = (v: unknown): v is HolidayStatus => v === "confirmed" || v === "unconfirmed";

export interface HolidayInput {
  /** "YYYY-MM-DD" hoặc null (chỉ khi Chưa xác nhận). */
  date: string | null;
  name: string;
  status: HolidayStatus;
  note: string | null;
  /** Năm của ngày; ngày trống thì lấy năm gửi lên. */
  year: number;
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" có thật, năm 2000–2100 → giữ nguyên; sai → null. */
export function parseYmd(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = YMD_RE.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < HOLIDAY_YEAR_MIN || y > HOLIDAY_YEAR_MAX) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? raw.trim() : null;
}

/** Thân thêm / sửa ngày lễ: { date: "YYYY-MM-DD" | "" | null, name, status, note, year }. Đã xác nhận mà trống ngày → lỗi ở ô Ngày. */
export function parseHolidayInput(body: unknown): FieldParse<HolidayInput, HolidayField> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, field: null, message: RULES_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
  if (!name) return { ok: false, field: "name", message: RULES_MSG.holidayNameRequired };
  if (name.length > HOLIDAY_NAME_MAX) return { ok: false, field: "name", message: RULES_MSG.holidayNameTooLong };
  if (!isHolidayStatus(b.status)) return { ok: false, field: "status", message: RULES_MSG.holidayStatusInvalid };
  const rawDate = typeof b.date === "string" ? b.date.trim() : b.date ?? null;
  let date: string | null = null;
  if (rawDate !== null && rawDate !== "") {
    date = parseYmd(rawDate);
    if (!date) return { ok: false, field: "date", message: RULES_MSG.holidayDateInvalid };
  }
  if (b.status === "confirmed" && !date) return { ok: false, field: "date", message: RULES_MSG.holidayDateRequired };
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length > HOLIDAY_NOTE_MAX) return { ok: false, field: "note", message: RULES_MSG.holidayNoteTooLong };
  const year = date ? Number(date.slice(0, 4)) : intIn(b.year, HOLIDAY_YEAR_MIN, HOLIDAY_YEAR_MAX);
  if (year === null) return { ok: false, field: "year", message: RULES_MSG.holidayYearInvalid };
  return { ok: true, value: { date, name, status: b.status, note: note || null, year } };
}

// ---------- Công chuẩn / công thực tế ----------

/** Dòng ngày lễ tối thiểu để tính. date "YYYY-MM-DD" hoặc null. */
export interface HolidayLike {
  date: string | null;
  status: string;
  year: number;
}

/** Tập ngày lễ ĐÃ XÁC NHẬN có ngày ("YYYY-MM-DD") — chỉ các ngày này trừ công chuẩn / không tính công. */
export function confirmedHolidaySet(rows: readonly HolidayLike[]): Set<string> {
  return new Set(rows.flatMap((r) => (r.status === "confirmed" && r.date ? [r.date] : [])));
}

/** Thứ ISO của ngày "YYYY-MM-DD". */
export function isoWeekdayOfYmd(ymd: string): number {
  const dow = new Date(`${ymd.slice(0, 10)}T00:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** Mọi ngày "YYYY-MM-DD" của tháng (`month` 1–12). */
export function daysOfMonth(year: number, month: number): string[] {
  const n = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return Array.from({ length: n }, (_, i) => `${year}-${mm}-${String(i + 1).padStart(2, "0")}`);
}

/** Ngày có tính công: thứ làm việc trong tuần và không phải lễ đã xác nhận. */
export function isWorkDay(ymd: string, workWeekdays: readonly number[], holidays: ReadonlySet<string>): boolean {
  return workWeekdays.includes(isoWeekdayOfYmd(ymd)) && !holidays.has(ymd);
}

/** Công chuẩn tháng = số ngày làm việc trong tuần của tháng − lễ đã xác nhận rơi vào các ngày đó. */
export function standardDaysOf(year: number, month: number, workWeekdays: readonly number[], holidays: ReadonlySet<string>): number {
  return daysOfMonth(year, month).filter((d) => isWorkDay(d, workWeekdays, holidays)).length;
}

/** Công chuẩn theo kỳ "YYYY-MM". */
export function standardDaysOfPeriod(period: string, workWeekdays: readonly number[], holidays: ReadonlySet<string>): number {
  return standardDaysOf(Number(period.slice(0, 4)), Number(period.slice(5, 7)), workWeekdays, holidays);
}

/** Công chuẩn 12 tháng của 1 năm (dòng chỉ đọc ở màn Cài đặt). */
export function standardDaysOfYear(year: number, workWeekdays: readonly number[], holidays: ReadonlySet<string>): { period: string; days: number }[] {
  return Array.from({ length: 12 }, (_, i) => ({
    period: `${year}-${String(i + 1).padStart(2, "0")}`,
    days: standardDaysOf(year, i + 1, workWeekdays, holidays),
  }));
}

/**
 * Công thực tế + Ngày PC cơm của 1 người trong kỳ: mỗi ngày làm việc (không phải lễ đã xác nhận) có Check IN = 1 công — có OUT hay chưa
 * đều tính. Ngày ngoài kỳ, T7 / CN, lễ không tính. Ngày PC cơm = Công thực tế (G2).
 */
export function workedDaysOf(
  workDates: readonly string[],
  period: string,
  workWeekdays: readonly number[],
  holidays: ReadonlySet<string>,
): { worked: number; meal: number } {
  const days = new Set(workDates.filter((d) => d.slice(0, 7) === period && isWorkDay(d, workWeekdays, holidays)));
  return { worked: days.size, meal: days.size };
}

/**
 * Kỳ có ngày lễ Chưa xác nhận (ngày trong kỳ, hoặc chưa có ngày mà cùng năm) → màn Báo cáo ghi chú "công chuẩn chưa trừ các ngày này".
 */
export function hasUnconfirmedHoliday(period: string, rows: readonly HolidayLike[]): boolean {
  const year = Number(period.slice(0, 4));
  return rows.some((r) => r.status === "unconfirmed" && (r.date ? r.date.slice(0, 7) === period : r.year === year));
}

// ---------- Dữ liệu API (snake_case) ----------

export interface AttendanceSettingsApi {
  work_weekdays: number[];
  /** "HH:mm" */
  shift_start: string;
  /** "HH:mm" — giờ ra ca (OGS-423). */
  shift_end: string;
  late_grace_minutes: number;
  annual_leave_days: number;
  /** Đã có dòng cài đặt chưa (false = đang dùng giá trị dự phòng). */
  saved: boolean;
  /** Người xem sửa được không (CEO, Nhân sự, Tài chính & Nhân sự). */
  can_edit: boolean;
}

export interface HolidayApi {
  id: string;
  /** "YYYY-MM-DD" hoặc null (Chưa xác nhận, chưa có ngày). */
  date: string | null;
  name: string;
  status: HolidayStatus;
  note: string | null;
  year: number;
}

export interface HolidayYearApi {
  year: number;
  /** Các năm có trong bảng + năm nay, năm sau (để lọc). */
  years: number[];
  items: HolidayApi[];
  /** Công chuẩn từng tháng của năm theo quy tắc đang lưu. */
  months: { period: string; days: number }[];
  can_edit: boolean;
}

export function toSettingsApi(s: AttendanceSettings, saved: boolean, canEdit: boolean): AttendanceSettingsApi {
  return {
    work_weekdays: [...s.workWeekdays],
    shift_start: formatShiftClock(s.shiftStartMin),
    shift_end: formatShiftClock(s.shiftEndMin),
    late_grace_minutes: s.graceMinutes,
    annual_leave_days: s.annualLeaveDays,
    saved,
    can_edit: canEdit,
  };
}

export function toHolidayApi(r: { id: string; date: Date | null; name: string; status: string; note: string | null; year: number }): HolidayApi {
  return {
    id: r.id,
    date: r.date ? r.date.toISOString().slice(0, 10) : null,
    name: r.name,
    status: isHolidayStatus(r.status) ? r.status : "unconfirmed",
    note: r.note,
    year: r.year,
  };
}

/** Xếp ngày lễ: có ngày trước (tăng dần), chưa có ngày sau (theo tên). */
export function compareHolidays(a: HolidayApi, b: HolidayApi): number {
  if (a.date && b.date) return a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "vi");
  if (a.date) return -1;
  if (b.date) return 1;
  return a.name.localeCompare(b.name, "vi");
}

/** Năm để lọc: năm có trong bảng + năm nay + năm sau, tăng dần; bỏ năm trước 2026 kể cả khi có dữ liệu cũ (OGS-286). */
export function holidayYearOptions(tableYears: readonly number[], currentYear: number): number[] {
  return selectableYears([...new Set([...tableYears, currentYear, currentYear + 1])]).sort((a, b) => a - b);
}
