import { z } from "zod";

// Giờ làm việc CÔNG TY (owner 2026-10-28: "giờ làm việc công ty cho setup cài đặt" — T2–T6 08:00–17:00, T7 đến 15:00,
// nghỉ trưa 12:00–13:30). Lưu ở cấu hình chấm công (CheckinConfig, /attendance → Checkin Config): workDays · workStart ·
// endTime (giờ tan mặc định) · dayEnds (giờ tan riêng theo thứ, vd {"6":"15:00"}) · lunchStart / lunchEnd.
// THUẦN (client + server + node:test). Dùng ở: check-out (về sớm theo giờ tan của ĐÚNG ngày), Calendar → Phân bổ thời gian.

export interface WorkScheduleConfig {
  workDays?: string | null;
  workStart?: string | null;
  endTime?: string | null;
  lunchStart?: string | null;
  lunchEnd?: string | null;
  dayEnds?: unknown;
}

export interface WorkSchedule {
  /** 0 = CN, 1 = T2 … 6 = T7 (đã sắp). */
  workDays: number[];
  /** "HH:MM". */
  start: string;
  end: string;
  lunchStart: string;
  lunchEnd: string;
  /** Giờ tan riêng theo thứ (chỉ các thứ khác `end`). */
  dayEnds: Partial<Record<number, string>>;
}

export const DEFAULT_WORK_SCHEDULE: WorkSchedule = {
  workDays: [1, 2, 3, 4, 5, 6],
  start: "08:00",
  end: "17:00",
  lunchStart: "12:00",
  lunchEnd: "13:30",
  dayEnds: { 6: "15:00" },
};

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const hhmmSchema = z.string().regex(HHMM_RE, "Giờ phải có dạng HH:MM");

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

const validHhmm = (value: unknown): value is string => typeof value === "string" && HHMM_RE.test(value);

/** "1,2,3" → [1,2,3] (bỏ số lạ, trùng; sắp). */
export function parseWorkDays(raw: string | null | undefined): number[] {
  const days = (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  return [...new Set(days)].sort((a, b) => a - b);
}

/** JSON giờ tan theo thứ → chỉ giữ khoá 0–6 có giờ hợp lệ. */
export function parseDayEnds(raw: unknown): Partial<Record<number, string>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Partial<Record<number, string>> = {};
  for (const [key, value] of Object.entries(raw)) {
    const day = Number(key);
    if (Number.isInteger(day) && day >= 0 && day <= 6 && validHhmm(value)) out[day] = value;
  }
  return out;
}

/**
 * Cấu hình (có thể thiếu / sai từng phần) → lịch làm việc: phần sai dùng mặc định; giờ tan riêng không sau giờ bắt đầu
 * bị bỏ; nghỉ trưa sai (kết thúc ≤ bắt đầu) → mặc định.
 */
export function workScheduleFrom(config: WorkScheduleConfig | null | undefined): WorkSchedule {
  if (!config) return DEFAULT_WORK_SCHEDULE;
  const d = DEFAULT_WORK_SCHEDULE;
  const workDays = parseWorkDays(config.workDays);
  const start = validHhmm(config.workStart) ? config.workStart : d.start;
  const endRaw = validHhmm(config.endTime) ? config.endTime : d.end;
  const end = toMinutes(endRaw) > toMinutes(start) ? endRaw : d.end;
  const lunchOk = validHhmm(config.lunchStart) && validHhmm(config.lunchEnd) && toMinutes(config.lunchEnd) > toMinutes(config.lunchStart);
  const dayEnds = Object.fromEntries(
    Object.entries(parseDayEnds(config.dayEnds)).filter(([, value]) => value !== end && toMinutes(value as string) > toMinutes(start)),
  ) as Partial<Record<number, string>>;
  return {
    workDays: workDays.length ? workDays : d.workDays,
    start,
    end,
    lunchStart: lunchOk ? (config.lunchStart as string) : d.lunchStart,
    lunchEnd: lunchOk ? (config.lunchEnd as string) : d.lunchEnd,
    dayEnds,
  };
}

/** Giờ tan làm của thứ `dow` (0–6). */
export function dayEndOf(schedule: Pick<WorkSchedule, "end" | "dayEnds">, dow: number): string {
  return schedule.dayEnds[dow] ?? schedule.end;
}
