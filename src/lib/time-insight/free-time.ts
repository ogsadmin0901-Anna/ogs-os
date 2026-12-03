import type { Ymd } from "@/lib/calendar-time";
import type { DayPiece } from "@/lib/time-insight/month";
import type { MonthWeek } from "@/lib/time-insight/types";
import { isWorkDay, sessionsOn, type WorkHours, type WorkSession } from "@/lib/time-insight/work-hours";

// Thời gian trống trong giờ làm việc (tab "Phân bổ thời gian"). THUẦN — test: free-time.test.ts.
// Bận = MỌI sự kiện trên lịch của người đó (của họ + được mời, kể cả khối "Bận" không xem được nội dung), gộp các khối
// chồng / sát nhau. Trống = phần giờ làm của ngày (sessionsOn — T7 ngắn hơn) không bị sự kiện nào phủ; chỉ tính khoảng ≥ MIN_FREE_SLOT
// phút (khoảng lẻ giữa 2 cuộc họp không đủ để làm việc). "Còn lại" = phần trống từ thời điểm tải trở đi.

/** Khoảng trống ngắn nhất được tính. */
export const MIN_FREE_SLOT_MINUTES = 30;

export interface Interval {
  startMin: number;
  endMin: number;
}

export interface FreeSlot extends Interval {
  /** Đã qua hết (ngày trước hôm nay, hoặc hôm nay mà kết thúc trước bây giờ). */
  past: boolean;
}

export interface FreeDay {
  day: Ymd;
  working: boolean;
  /**
   * Ngày đã qua TRƯỚC khi người này bắt đầu dùng lịch (trackedFrom) — không có dữ liệu → không tính giờ làm / trống
   * (owner 2026-10-28: "giờ ngoài giờ làm việc sao tính trống").
   */
  untracked: boolean;
  /** Ngày trước hôm nay. */
  past: boolean;
  isToday: boolean;
  /** Phút làm việc của ngày (0 nếu không phải ngày làm việc). */
  capacityMinutes: number;
  /** Phút trong giờ làm bị sự kiện phủ. */
  busyMinutes: number;
  /** Tổng các khoảng trống ≥ MIN_FREE_SLOT_MINUTES. */
  freeMinutes: number;
  slots: FreeSlot[];
  /** Sự kiện cả ngày đã gộp (0–1440) — vẽ dải bận / trống. */
  busy: Interval[];
}

export interface FreeTime {
  minSlotMinutes: number;
  days: FreeDay[];
  /** Tổng giờ làm của tháng (mọi ngày làm việc). */
  capacityMinutes: number;
  /** Tổng trống (≥ 30 phút) cả tháng. */
  freeMinutes: number;
  /** Phần trống từ bây giờ tới hết tháng. */
  remainingFreeMinutes: number;
  /** Phần giờ làm từ bây giờ tới hết tháng. */
  remainingCapacityMinutes: number;
  /** Phút trong giờ làm có sự kiện. */
  busyWorkMinutes: number;
  /** Giờ làm của các ngày ĐÃ QUA (trước hôm nay, đã dùng lịch) + phần trong đó có sự kiện. */
  pastCapacityMinutes: number;
  pastBusyMinutes: number;
  byWeek: { weekKey: string; capacityMinutes: number; freeMinutes: number; remainingFreeMinutes: number }[];
}

/** Sắp + gộp khoảng chồng / chạm nhau; bỏ khoảng rỗng. */
export function mergeIntervals(list: readonly Interval[]): Interval[] {
  const sorted = list.filter((i) => i.endMin > i.startMin).sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const out: Interval[] = [];
  for (const item of sorted) {
    const last = out[out.length - 1];
    if (last && item.startMin <= last.endMin) out[out.length - 1] = { startMin: last.startMin, endMin: Math.max(last.endMin, item.endMin) };
    else out.push({ startMin: item.startMin, endMin: item.endMin });
  }
  return out;
}

const overlap = (a: Interval, b: Interval) => Math.max(0, Math.min(a.endMin, b.endMin) - Math.max(a.startMin, b.startMin));

/** Phần của `sessions` không bị `busy` (đã gộp) phủ. */
export function subtractIntervals(sessions: readonly Interval[], busy: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const session of sessions) {
    let cursor = session.startMin;
    for (const b of busy) {
      if (b.endMin <= cursor || b.startMin >= session.endMin) continue;
      if (b.startMin > cursor) out.push({ startMin: cursor, endMin: b.startMin });
      cursor = Math.max(cursor, b.endMin);
      if (cursor >= session.endMin) break;
    }
    if (cursor < session.endMin) out.push({ startMin: cursor, endMin: session.endMin });
  }
  return out;
}

/** Khoảng trống ≥ `minMinutes` trong giờ làm. */
export function freeSlots(sessions: readonly WorkSession[], busy: readonly Interval[], minMinutes = MIN_FREE_SLOT_MINUTES): Interval[] {
  return subtractIntervals(sessions, mergeIntervals(busy)).filter((slot) => slot.endMin - slot.startMin >= minMinutes);
}

const length = (i: Interval) => i.endMin - i.startMin;
const sum = (list: readonly Interval[]) => list.reduce((total, i) => total + length(i), 0);

export interface FreeTimeInput {
  days: readonly Ymd[];
  weeks: readonly MonthWeek[];
  /** Mảnh sự kiện theo ngày (đã cắt theo ngày giờ VN). */
  busy: readonly DayPiece[];
  hours: WorkHours;
  today: Ymd;
  /** Phút hiện tại trong ngày hôm nay. */
  nowMinute: number;
  minSlotMinutes?: number;
  /** Ngày bắt đầu dùng lịch (daily-load.ts trackingStart) — null = chưa có sự kiện nào. Chỉ ảnh hưởng ngày đã qua. */
  trackedFrom?: Ymd | null;
}

/** Phần của các khoảng nằm SAU `fromMin`. */
function minutesAfter(list: readonly Interval[], fromMin: number): number {
  return list.reduce((total, i) => total + Math.max(0, i.endMin - Math.max(i.startMin, fromMin)), 0);
}

interface BuiltDay {
  free: FreeDay;
  remainingFree: number;
  remainingCapacity: number;
}

function buildDay(day: Ymd, busyPieces: readonly Interval[], input: FreeTimeInput, min: number): BuiltDay {
  const busy = mergeIntervals(busyPieces);
  const working = isWorkDay(day, input.hours);
  const past = day < input.today;
  const isToday = day === input.today;
  // "Bây giờ" của ngày: ngày qua = hết ngày, hôm nay = phút hiện tại, tương lai = đầu ngày.
  const nowInDay = past ? Number.POSITIVE_INFINITY : isToday ? input.nowMinute : Number.NEGATIVE_INFINITY;
  const untracked = past && input.trackedFrom !== undefined && (input.trackedFrom === null || day < input.trackedFrom);
  if (!working || untracked) {
    const free: FreeDay = { day, working, untracked, past, isToday, capacityMinutes: 0, busyMinutes: 0, freeMinutes: 0, slots: [], busy };
    return { free, remainingFree: 0, remainingCapacity: 0 };
  }
  const sessions = sessionsOn(input.hours, day);
  const slots = subtractIntervals(sessions, busy).filter((slot) => length(slot) >= min);
  const free: FreeDay = {
    day,
    working,
    untracked,
    past,
    isToday,
    capacityMinutes: sessions.reduce((total, s) => total + (s.endMin - s.startMin), 0),
    busyMinutes: sessions.reduce((total, s) => total + busy.reduce((acc, b) => acc + overlap(s, b), 0), 0),
    freeMinutes: sum(slots),
    slots: slots.map((slot) => ({ ...slot, past: slot.endMin <= nowInDay })),
    busy,
  };
  return {
    free,
    remainingFree: minutesAfter(slots, nowInDay),
    remainingCapacity: minutesAfter(sessions, nowInDay),
  };
}

/** Thời gian trống của các ngày `days` (thường là cả tháng) + tổng theo tuần. */
export function buildFreeTime(input: FreeTimeInput): FreeTime {
  const min = input.minSlotMinutes ?? MIN_FREE_SLOT_MINUTES;
  const byDay = new Map<Ymd, Interval[]>();
  for (const piece of input.busy) byDay.set(piece.day, [...(byDay.get(piece.day) ?? []), { startMin: piece.startMin, endMin: piece.endMin }]);
  const built = input.days.map((day) => buildDay(day, byDay.get(day) ?? [], input, min));
  const total = (pick: (d: BuiltDay) => number, list: readonly BuiltDay[] = built) => list.reduce((acc, d) => acc + pick(d), 0);
  return {
    minSlotMinutes: min,
    days: built.map((d) => d.free),
    capacityMinutes: total((d) => d.free.capacityMinutes),
    freeMinutes: total((d) => d.free.freeMinutes),
    remainingFreeMinutes: total((d) => d.remainingFree),
    remainingCapacityMinutes: total((d) => d.remainingCapacity),
    busyWorkMinutes: total((d) => d.free.busyMinutes),
    pastCapacityMinutes: total((d) => (d.free.past ? d.free.capacityMinutes : 0)),
    pastBusyMinutes: total((d) => (d.free.past ? d.free.busyMinutes : 0)),
    byWeek: input.weeks.map((week) => {
      const inWeek = built.filter((d) => d.free.day >= week.from && d.free.day <= week.to);
      return {
        weekKey: week.key,
        capacityMinutes: total((d) => d.free.capacityMinutes, inWeek),
        freeMinutes: total((d) => d.free.freeMinutes, inWeek),
        remainingFreeMinutes: total((d) => d.remainingFree, inWeek),
      };
    }),
  };
}
