import { DAY_MS, MINUTES_PER_DAY, addDays, vnInstant, vnYmd, type Ymd } from "@/lib/calendar-time";
import { isoWeekKey, isoWeekNumber, monthDays, monthFirstDay, monthLastDay, shiftMonth } from "@/lib/calendar-periods";
import type { MonthWeek } from "@/lib/time-insight/types";

// Tháng + cắt khối theo ngày giờ VN cho tab "Phân bổ thời gian". THUẦN.

const MINUTE_MS = 60_000;

/** Tuần ISO (T2 → CN) giao với tháng, cắt theo tháng. */
export function monthWeeks(month: string): MonthWeek[] {
  const weeks: MonthWeek[] = [];
  for (const day of monthDays(month)) {
    const key = isoWeekKey(day);
    const last = weeks[weeks.length - 1];
    if (last && last.key === key) weeks[weeks.length - 1] = { ...last, to: day };
    else weeks.push({ key, number: isoWeekNumber(key), from: day, to: day });
  }
  return weeks;
}

/** Khoảng thời điểm của tháng: [ngày 1 00:00, ngày 1 tháng sau 00:00) giờ VN. */
export function monthRange(month: string): { from: Date; to: Date; firstDay: Ymd; lastDay: Ymd; nextFirstDay: Ymd } {
  const firstDay = monthFirstDay(month);
  const nextFirstDay = monthFirstDay(shiftMonth(month, 1));
  return { from: vnInstant(firstDay, 0), to: vnInstant(nextFirstDay, 0), firstDay, lastDay: monthLastDay(month), nextFirstDay };
}

/** 1 mảnh của khối trong 1 ngày (giờ VN): [startMin, endMin) với 0 ≤ startMin < endMin ≤ 1440. */
export interface DayPiece {
  day: Ymd;
  startMin: number;
  endMin: number;
}

/**
 * Cắt khoảng [start, end) thành các mảnh theo ngày giờ VN — khối qua nửa đêm (dữ liệu cũ / nhập tay) tách thành 2 ngày.
 * Khoảng rỗng / ngược → []. `clip` = chỉ lấy phần nằm trong khoảng đó.
 */
export function splitByDay(start: Date, end: Date, clip?: { from: Date; to: Date }): DayPiece[] {
  let from = start.getTime();
  let to = end.getTime();
  if (clip) {
    from = Math.max(from, clip.from.getTime());
    to = Math.min(to, clip.to.getTime());
  }
  if (!(to > from)) return [];
  const pieces: DayPiece[] = [];
  let day = vnYmd(new Date(from));
  while (true) {
    const dayStart = vnInstant(day, 0).getTime();
    const dayEnd = dayStart + DAY_MS;
    const pieceFrom = Math.max(from, dayStart);
    const pieceTo = Math.min(to, dayEnd);
    if (pieceTo > pieceFrom) {
      pieces.push({
        day,
        startMin: Math.round((pieceFrom - dayStart) / MINUTE_MS),
        endMin: Math.min(MINUTES_PER_DAY, Math.round((pieceTo - dayStart) / MINUTE_MS)),
      });
    }
    if (dayEnd >= to) break;
    day = addDays(day, 1);
  }
  return pieces.filter((piece) => piece.endMin > piece.startMin);
}

/** Tuần (key) của 1 ngày trong danh sách tuần của tháng — ngoài tháng → null. */
export function weekOfDay(weeks: readonly MonthWeek[], day: Ymd): string | null {
  return weeks.find((week) => day >= week.from && day <= week.to)?.key ?? null;
}
