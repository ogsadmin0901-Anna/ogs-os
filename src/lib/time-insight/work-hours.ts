import { dayOfWeek, formatMinutes, type Ymd } from "@/lib/calendar-time";
import { dayEndOf, toMinutes, workScheduleFrom, type WorkSchedule, type WorkScheduleConfig } from "@/lib/work-schedule";

// Giờ làm việc dùng để tính "thời gian trống" + "giờ làm mỗi ngày" (tab Phân bổ thời gian). THUẦN.
// Nguồn: giờ làm việc công ty (src/lib/work-schedule.ts — hiện dùng mặc định, chưa có nơi cấu hình): mỗi thứ làm việc 1 ca
// [bắt đầu, giờ tan của thứ đó] trừ nghỉ trưa (vd T2–T6 08:00–17:00, T7 08:00–15:00, nghỉ 12:00–13:30).

export interface WorkSession {
  startMin: number;
  endMin: number;
}

export interface WorkHours {
  /** Thứ làm việc: 0 = CN, 1 = T2 … 6 = T7. */
  workDays: number[];
  /** Ca làm theo thứ (đã sắp, không chồng nhau, đã trừ nghỉ trưa) — thứ không làm: không có khoá. */
  byDay: Partial<Record<number, WorkSession[]>>;
  /** Khung giờ làm theo thứ [bắt đầu, tan] — ngoài khung (hoặc ngày nghỉ) là làm ngoài giờ. */
  officeByDay: Partial<Record<number, WorkSession>>;
  lunch: WorkSession;
  source: "config" | "default";
}

/** Ca làm [start, end] trừ nghỉ trưa (nếu nằm trong). */
function sessionsBetween(start: number, end: number, lunch: WorkSession): WorkSession[] {
  const parts: WorkSession[] = [
    { startMin: start, endMin: Math.min(end, lunch.startMin) },
    { startMin: Math.max(start, lunch.endMin), endMin: end },
  ];
  return parts.filter((part) => part.endMin > part.startMin);
}

function hoursOf(schedule: WorkSchedule, source: WorkHours["source"]): WorkHours {
  const lunch = { startMin: toMinutes(schedule.lunchStart), endMin: toMinutes(schedule.lunchEnd) };
  const start = toMinutes(schedule.start);
  const office = schedule.workDays.map((dow) => [dow, { startMin: start, endMin: toMinutes(dayEndOf(schedule, dow)) }] as const);
  return {
    workDays: schedule.workDays,
    byDay: Object.fromEntries(office.map(([dow, w]) => [dow, sessionsBetween(w.startMin, w.endMin, lunch)])),
    officeByDay: Object.fromEntries(office),
    lunch,
    source,
  };
}

export const DEFAULT_WORK_HOURS: WorkHours = hoursOf(workScheduleFrom(null), "default");

/** Giờ làm từ cấu hình công ty; chưa có cấu hình → mặc định (T2–T6 08:00–17:00, T7 đến 15:00). */
export function workHoursFromConfig(config: WorkScheduleConfig | null | undefined): WorkHours {
  return config ? hoursOf(workScheduleFrom(config), "config") : DEFAULT_WORK_HOURS;
}

export function isWorkDay(day: Ymd, hours: Pick<WorkHours, "workDays">): boolean {
  return hours.workDays.includes(dayOfWeek(day));
}

/** Ca làm của ngày `day` ([] nếu không phải ngày làm việc). */
export function sessionsOn(hours: Pick<WorkHours, "byDay">, day: Ymd): WorkSession[] {
  return hours.byDay[dayOfWeek(day)] ?? [];
}

/** Khung giờ làm [bắt đầu, tan] của ngày `day` — null nếu ngày nghỉ. */
export function officeOn(hours: Pick<WorkHours, "officeByDay">, day: Ymd): WorkSession | null {
  return hours.officeByDay[dayOfWeek(day)] ?? null;
}

const capacityOf = (sessions: readonly WorkSession[]) => sessions.reduce((sum, s) => sum + (s.endMin - s.startMin), 0);

/** Phút làm việc của ngày `day` (0 nếu ngày nghỉ). */
export function dayCapacity(hours: Pick<WorkHours, "byDay">, day: Ymd): number {
  return capacityOf(sessionsOn(hours, day));
}

/** Phút làm của ngày làm việc DÀI NHẤT (ngày "đủ") — mốc để quy đổi mục tiêu giờ cho ngày ngắn (vd T7). */
export function fullDayCapacity(hours: Pick<WorkHours, "byDay">): number {
  return Math.max(0, ...Object.values(hours.byDay).map((sessions) => capacityOf(sessions ?? [])));
}

const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

/** [1,2,3,4,5,6] → "T2–T7" · [1,3,5] → "T2, T4, T6". */
export function formatWorkDays(days: readonly number[]): string {
  if (days.length === 0) return "—";
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  if (contiguous && days.length >= 3) return `${WEEKDAY_SHORT[days[0]]}–${WEEKDAY_SHORT[days[days.length - 1]]}`;
  return days.map((d) => WEEKDAY_SHORT[d]).join(", ");
}

/** "T2–T6 08:00–17:00 · T7 08:00–15:00 · nghỉ trưa 12:00–13:30" (gộp các thứ cùng khung giờ). */
export function formatWorkHours(hours: WorkHours): string {
  const groups = new Map<string, number[]>();
  for (const dow of hours.workDays) {
    const w = hours.officeByDay[dow];
    if (!w) continue;
    const label = `${formatMinutes(w.startMin)}–${formatMinutes(w.endMin)}`;
    groups.set(label, [...(groups.get(label) ?? []), dow]);
  }
  const parts = [...groups].map(([label, days]) => `${formatWorkDays(days)} ${label}`);
  return [...parts, `nghỉ trưa ${formatMinutes(hours.lunch.startMin)}–${formatMinutes(hours.lunch.endMin)}`].join(" · ");
}
