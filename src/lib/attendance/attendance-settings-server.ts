import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { currentVnMonth } from "@/lib/attendance/attendance-model";
import { clampStartYear } from "@/lib/company-start";
import { ATTENDANCE_SETTINGS_ID, loadAttendanceSettings } from "@/lib/attendance/attendance-config";
import { OtError, canEditAttendanceSettings, canViewOtReport } from "@/lib/attendance/ot-model";
import type { OtActor } from "@/lib/attendance/ot-server";
import {
  HOLIDAY_YEAR_MAX,
  HOLIDAY_YEAR_MIN,
  RULES_MSG,
  compareHolidays,
  confirmedHolidaySet,
  holidayYearOptions,
  parseHolidayInput,
  parseSettingsInput,
  standardDaysOfYear,
  toHolidayApi,
  toSettingsApi,
  type AttendanceSettingsApi,
  type HolidayApi,
  type HolidayInput,
  type HolidayYearApi,
} from "@/lib/attendance/attendance-rules-model";

// Cài đặt chấm công (OGS-246) — phần máy chủ của tab "Cài đặt chấm công": Quy tắc chung (bảng attendance_settings) + Ngày nghỉ lễ (bảng
// holiday). Luật thuần: attendance-rules-model.ts. Mọi hàm nhận `actor` dựng từ phiên / token ở route (otActorOf) — KHÔNG nhận người dùng
// từ client.
//  - Xem: ai xem được Báo cáo chấm công (canViewOtReport). Sửa: CEO, Nhân sự, Tài chính & Nhân sự (canEditAttendanceSettings). Thiếu
//    quyền → 403, dữ liệu không đổi (AC6).
//  - Đổi quy tắc / ngày lễ không đụng bản chốt kỳ đã khoá (attendance_periods) — báo cáo kỳ đã khoá đọc số trong bản chốt (AC8).

const forbidden = () => new OtError(403, "forbidden", "forbidden");
const bad = (code: string, message: string) => new OtError(400, code, message);

const HOLIDAY_SELECT = { id: true, date: true, name: true, status: true, note: true, year: true } as const;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
const isNotFound = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025";

function assertView(actor: OtActor) {
  if (!canViewOtReport(actor)) throw forbidden();
}

function assertEdit(actor: OtActor) {
  if (!canEditAttendanceSettings(actor)) throw forbidden();
}

export async function getAttendanceSettings(actor: OtActor): Promise<AttendanceSettingsApi> {
  assertView(actor);
  const { settings, saved } = await loadAttendanceSettings();
  return toSettingsApi(settings, saved, canEditAttendanceSettings(actor));
}

/** Lưu Quy tắc chung (1 dòng 'company' — tạo nếu chưa có). Sai dữ liệu → 400 kèm câu báo, không ghi gì. */
export async function saveAttendanceSettings(actor: OtActor, body: unknown): Promise<AttendanceSettingsApi> {
  assertEdit(actor);
  const parsed = parseSettingsInput(body);
  if (!parsed.ok) throw bad("settings_invalid", parsed.message);
  const v = parsed.value;
  const data = {
    workWeekdays: v.workWeekdays,
    shiftStartMin: v.shiftStartMin,
    lateGraceMinutes: v.graceMinutes,
    // OGS-423: không gửi giờ ra ca (App cũ) → giữ giờ đang lưu (mặc định 18:00 của cột).
    ...(v.shiftEndMin === undefined ? {} : { shiftEndMin: v.shiftEndMin }),
    annualLeaveDays: v.annualLeaveDays,
    updatedById: actor.userId,
  };
  await db.attendanceSetting.upsert({ where: { id: ATTENDANCE_SETTINGS_ID }, create: { id: ATTENDANCE_SETTINGS_ID, ...data }, update: data });
  return getAttendanceSettings(actor);
}

/** ?year= → năm 2000–2100; trống → năm nay (giờ VN); sai → 400; năm trước 2026 (link cũ) → 2026 (OGS-286). */
function parseYear(raw: string | null | undefined, now: Date): number {
  const v = (raw ?? "").trim();
  if (!v) return clampStartYear(currentVnMonth(now).year);
  const n = /^\d{4}$/.test(v) ? Number(v) : NaN;
  if (!(n >= HOLIDAY_YEAR_MIN && n <= HOLIDAY_YEAR_MAX)) throw bad("holiday_invalid", RULES_MSG.holidayYearInvalid);
  return clampStartYear(n);
}

/** Ngày nghỉ lễ của 1 năm + năm để lọc + công chuẩn 12 tháng theo quy tắc đang lưu. */
export async function listHolidayYear(actor: OtActor, rawYear: string | null, now: Date): Promise<HolidayYearApi> {
  assertView(actor);
  const year = parseYear(rawYear, now);
  const [rows, years, { settings }] = await Promise.all([
    db.holiday.findMany({ where: { year }, select: HOLIDAY_SELECT }),
    db.holiday.findMany({ select: { year: true }, distinct: ["year"] }),
    loadAttendanceSettings(),
  ]);
  const items = rows.map(toHolidayApi).sort(compareHolidays);
  return {
    year,
    years: holidayYearOptions(
      years.map((y) => y.year),
      currentVnMonth(now).year,
    ),
    items,
    months: standardDaysOfYear(year, settings.workWeekdays, confirmedHolidaySet(items)),
    can_edit: canEditAttendanceSettings(actor),
  };
}

const holidayData = (v: HolidayInput) => ({
  date: v.date ? new Date(`${v.date}T00:00:00Z`) : null,
  name: v.name,
  status: v.status,
  note: v.note,
  year: v.year,
});

function parseHoliday(body: unknown): HolidayInput {
  const parsed = parseHolidayInput(body);
  if (!parsed.ok) throw bad("holiday_invalid", parsed.message);
  return parsed.value;
}

const duplicate = () => new OtError(409, "holiday_duplicate", RULES_MSG.holidayDuplicate);
const notFound = () => new OtError(404, "holiday_not_found", RULES_MSG.holidayNotFound);

export async function createHoliday(actor: OtActor, body: unknown): Promise<HolidayApi> {
  assertEdit(actor);
  const v = parseHoliday(body);
  try {
    return toHolidayApi(await db.holiday.create({ data: holidayData(v), select: HOLIDAY_SELECT }));
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate();
    throw err;
  }
}

export async function updateHoliday(actor: OtActor, id: string, body: unknown): Promise<HolidayApi> {
  assertEdit(actor);
  if (!id || id.length > 40) throw notFound();
  const v = parseHoliday(body);
  try {
    return toHolidayApi(await db.holiday.update({ where: { id }, data: holidayData(v), select: HOLIDAY_SELECT }));
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate();
    if (isNotFound(err)) throw notFound();
    throw err;
  }
}

export async function deleteHoliday(actor: OtActor, id: string): Promise<{ id: string }> {
  assertEdit(actor);
  if (!id || id.length > 40) throw notFound();
  const { count } = await db.holiday.deleteMany({ where: { id } });
  if (count !== 1) throw notFound();
  return { id };
}
