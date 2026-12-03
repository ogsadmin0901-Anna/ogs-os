import type { Ymd } from "@/lib/calendar-time";
import type { FreeDay, Interval } from "@/lib/time-insight/free-time";
import { dayCapacity, fullDayCapacity, officeOn, type WorkHours } from "@/lib/time-insight/work-hours";

// Giờ làm MỖI NGÀY trên lịch (tab "Phân bổ thời gian" → Hiệu quả) — owner 2026-10-28: "phân bổ thời gian 1 ngày cho làm
// việc tầm 5–6h là ổn, nhiều hơn hay ngoài giờ thì note vào đánh giá cao" + giờ làm công ty (work-schedule.ts, vd T2–T6
// 08:00–17:00, T7 đến 15:00). THUẦN — test: daily-load.test.ts.
//  - Giờ của 1 ngày = mọi sự kiện trên lịch của người đó (việc, việc tự log, họp, "Bận"), khối chồng giờ gộp lại (không
//    cộng 2 lần) — đã gộp sẵn ở FreeDay.busy.
//  - Ngoài giờ = phần nằm ngoài khung giờ làm của ngày đó (T7: sau 15:00) + mọi giờ của ngày nghỉ.
//  - Mục tiêu 5–6h là của ngày làm ĐỦ (ngày dài nhất); ngày ngắn (T7) quy đổi theo tỉ lệ giờ làm (5,5h / 7,5h → ~3,7–4,4h).
//  - Chỉ đánh giá NGÀY LÀM VIỆC ĐÃ QUA (hôm nay chưa hết ngày): dưới mục tiêu thiếu · trong khoảng ổn · trên làm nhiều.
//  - Chỉ tính từ ngày BẮT ĐẦU DÙNG LỊCH (trackingStart): công ty dùng chính thức từ CALENDAR_LIVE_FROM (owner: "ngày 26
//    công ty tao mới xài chính thức nên những tuần trước không có data") và từ sự kiện đầu tiên của người đó — ngày trước
//    đó không có dữ liệu, tính vào sẽ kéo TB xuống sai.

/** Ngày công ty bắt đầu dùng Lịch chính thức. */
export const CALENDAR_LIVE_FROM: Ymd = "2026-10-26";

/** Ngày bắt đầu có dữ liệu lịch của 1 người = muộn hơn giữa CALENDAR_LIVE_FROM và ngày có sự kiện đầu tiên (null = chưa có). */
export function trackingStart(firstEventDay: Ymd | null): Ymd | null {
  if (firstEventDay === null) return null;
  return firstEventDay > CALENDAR_LIVE_FROM ? firstEventDay : CALENDAR_LIVE_FROM;
}

/** Mục tiêu của 1 ngày làm ĐỦ. */
export const DAILY_OK_MIN_MINUTES = 5 * 60;
export const DAILY_OK_MAX_MINUTES = 6 * 60;
/** Cần ít nhất chừng này ngày làm việc đã qua mới kết luận về trung bình. */
export const MIN_JUDGED_DAYS = 3;
const LIST_CAP = 8;

export type DayLoadLevel = "low" | "ok" | "high";

export interface DayTarget {
  minMinutes: number;
  maxMinutes: number;
}

export interface DayLoad {
  day: Ymd;
  working: boolean;
  /** Tổng phút có sự kiện trong ngày (đã gộp chồng giờ). */
  minutes: number;
  /** Phút ngoài khung giờ làm của ngày (ngày nghỉ: cả ngày). */
  outsideMinutes: number;
  /** Mục tiêu của ngày (ngày nghỉ: null). */
  target: DayTarget | null;
  /** Chỉ ngày làm việc đã qua; còn lại null. */
  level: DayLoadLevel | null;
}

export interface DailyLoadReport {
  /** Tính từ ngày này (trackingStart) — null: người này chưa có sự kiện nào trên lịch. */
  fromDay: Ymd | null;
  /** Số ngày làm việc đã qua được đánh giá. */
  judgedDays: number;
  /** TB phút / ngày làm việc đã qua — null khi chưa có ngày nào. */
  avgMinutes: number | null;
  /** TB mục tiêu của các ngày đã đánh giá (ngày đủ 5–6h, T7 quy đổi) — null khi chưa có ngày nào. */
  avgTarget: DayTarget | null;
  lowDays: number;
  okDays: number;
  highDays: number;
  /** Tổng phút ngoài giờ (mọi ngày tới hôm nay) + số ngày có làm ngoài giờ. */
  overtimeMinutes: number;
  overtimeDays: number;
  /** Ngày làm nhiều hoặc có ngoài giờ — nhiều giờ nhất trước (tối đa LIST_CAP). */
  standout: DayLoad[];
}

const length = (i: Interval) => i.endMin - i.startMin;
const overlap = (a: Interval, b: Interval) => Math.max(0, Math.min(a.endMin, b.endMin) - Math.max(a.startMin, b.startMin));

/** Mục tiêu của ngày có `capacity` phút làm, so với ngày đủ `fullCapacity` phút. */
export function targetFor(capacity: number, fullCapacity: number): DayTarget {
  const scale = fullCapacity > 0 ? Math.min(1, capacity / fullCapacity) : 1;
  return { minMinutes: Math.round(DAILY_OK_MIN_MINUTES * scale), maxMinutes: Math.round(DAILY_OK_MAX_MINUTES * scale) };
}

export function levelOf(minutes: number, target: DayTarget = targetFor(1, 1)): DayLoadLevel {
  if (minutes < target.minMinutes) return "low";
  return minutes > target.maxMinutes ? "high" : "ok";
}

type DayInput = Pick<FreeDay, "day" | "working" | "past" | "isToday" | "busy">;

/** 1 ngày: tổng giờ + ngoài giờ + mục tiêu + mức (ngày làm việc đã qua). */
export function dayLoad(day: DayInput, hours: Pick<WorkHours, "byDay" | "officeByDay">): DayLoad {
  const minutes = day.busy.reduce((sum, i) => sum + length(i), 0);
  const office = day.working ? officeOn(hours, day.day) : null;
  const inside = office ? day.busy.reduce((sum, i) => sum + overlap(i, office), 0) : 0;
  const target = day.working ? targetFor(dayCapacity(hours, day.day), fullDayCapacity(hours)) : null;
  return {
    day: day.day,
    working: day.working,
    minutes,
    outsideMinutes: minutes - inside,
    target,
    level: target && day.past ? levelOf(minutes, target) : null,
  };
}

const mean = (values: readonly number[]) => Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);

/** Các ngày của tháng (FreeTime.days) → báo cáo giờ làm mỗi ngày, chỉ từ `fromDay`. Ngày tương lai không tính. */
export function buildDailyLoad(days: readonly DayInput[], fromDay: Ymd | null, hours: Pick<WorkHours, "byDay" | "officeByDay">): DailyLoadReport {
  const loads = fromDay === null ? [] : days.filter((d) => (d.past || d.isToday) && d.day >= fromDay).map((d) => dayLoad(d, hours));
  const judged = loads.filter((d) => d.level !== null);
  const count = (level: DayLoadLevel) => judged.filter((d) => d.level === level).length;
  const overtime = loads.filter((d) => d.outsideMinutes > 0);
  const standout = loads
    .filter((d) => d.level === "high" || d.outsideMinutes > 0)
    .sort((a, b) => b.minutes - a.minutes || a.day.localeCompare(b.day));
  const targets = judged.flatMap((d) => (d.target ? [d.target] : []));
  return {
    fromDay,
    judgedDays: judged.length,
    avgMinutes: judged.length ? mean(judged.map((d) => d.minutes)) : null,
    avgTarget: targets.length ? { minMinutes: mean(targets.map((t) => t.minMinutes)), maxMinutes: mean(targets.map((t) => t.maxMinutes)) } : null,
    lowDays: count("low"),
    okDays: count("ok"),
    highDays: count("high"),
    overtimeMinutes: overtime.reduce((sum, d) => sum + d.outsideMinutes, 0),
    overtimeDays: overtime.length,
    standout: standout.slice(0, LIST_CAP),
  };
}
