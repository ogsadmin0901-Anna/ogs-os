import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import { inRange, overlapDays, type DayRange } from "@/lib/calendar-month";
import type { AppLocale } from "@/i18n/locale";

// Sprint trên lịch tuần (lịch chạy theo sprint): sprint của tuần đang xem, vị trí tuần trong sprint,
// sprint trước / sau, các đoạn sprint trong tuần (vạch ranh giới khi sprint bắt đầu / kết thúc giữa tuần).
// File thường (không "use client") → server page chuẩn hoá dữ liệu getSprints, client dùng lại các hàm thuần.

export type CalendarSprintStatus = "PLANNING" | "ACTIVE" | "COMPLETED";

export interface CalendarSprint {
  id: string;
  name: string;
  goal: string | null;
  status: CalendarSprintStatus;
  /** Ngày bắt đầu (tính cả). */
  start: Ymd;
  /** Ngày kết thúc (tính cả). */
  end: Ymd;
  /** Work item thuộc sprint — lọc panel "Việc cần làm" theo sprint. */
  itemIds: string[];
}

/** Dữ liệu từ getSprints (qua cache Redis ngày có thể đã thành chuỗi ISO). */
interface RawSprint {
  id: string;
  name: string;
  goal: string | null;
  status: string;
  startDate: Date | string | null;
  endDate: Date | string | null;
  workItems: { id: string }[];
}

const STATUSES: readonly CalendarSprintStatus[] = ["PLANNING", "ACTIVE", "COMPLETED"];

function toYmd(value: Date | string | null): Ymd | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/** Chỉ giữ sprint có đủ ngày bắt đầu / kết thúc (sprint chưa đặt ngày không đặt được lên lịch), sắp theo ngày bắt đầu. */
export function toCalendarSprints(raw: readonly RawSprint[]): CalendarSprint[] {
  return raw
    .flatMap((sprint) => {
      const start = toYmd(sprint.startDate);
      const end = toYmd(sprint.endDate);
      if (!start || !end || end < start) return [];
      const status = STATUSES.find((s) => s === sprint.status) ?? "PLANNING";
      const goal = sprint.goal?.trim() || null;
      return [{ id: sprint.id, name: sprint.name, goal, status, start, end, itemIds: sprint.workItems.map((item) => item.id) }];
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

const rangeOf = (sprint: CalendarSprint): DayRange => ({ from: sprint.start, to: sprint.end });

/** Sprint của tuần đang xem: phủ nhiều ngày nhất của tuần; bằng nhau → sprint đang chạy, rồi sprint bắt đầu sớm hơn. */
export function sprintForWeek(sprints: readonly CalendarSprint[], week: DayRange): CalendarSprint | null {
  let best: CalendarSprint | null = null;
  let bestDays = 0;
  for (const sprint of sprints) {
    const days = overlapDays(rangeOf(sprint), week);
    if (days === 0) continue;
    const better = days > bestDays || (days === bestDays && sprint.status === "ACTIVE" && best?.status !== "ACTIVE");
    if (better) {
      best = sprint;
      bestDays = days;
    }
  }
  return best;
}

const DAY_MS = 86_400_000;
const dayMs = (ymd: Ymd) => Date.parse(`${ymd}T00:00:00Z`);

/**
 * Tuần thứ mấy / tổng số tuần CỦA SPRINT (tuần sprint = 7 ngày tính từ ngày bắt đầu; sprint 14 ngày = 2 tuần,
 * kể cả khi bắt đầu giữa tuần lịch). Tuần lịch đang xem thuộc tuần sprint chứa điểm giữa phần giao nhau.
 */
export function sprintWeekPosition(sprint: CalendarSprint, week: DayRange): { index: number; total: number } {
  const start = dayMs(sprint.start);
  const total = Math.max(1, Math.ceil(((dayMs(sprint.end) - start) / DAY_MS + 1) / 7));
  const from = Math.max(dayMs(week.from), start);
  const to = Math.min(dayMs(week.to), dayMs(sprint.end));
  const middleDay = ((from + to) / 2 - start) / DAY_MS;
  const index = Math.min(total, Math.max(1, Math.floor(middleDay / 7) + 1));
  return { index, total };
}

/** Sprint chứa ngày `day` (sprint chồng ngày: ưu tiên sprint đang chạy). */
export function sprintAt(sprints: readonly CalendarSprint[], day: Ymd): CalendarSprint | null {
  const matches = sprints.filter((sprint) => inRange(day, rangeOf(sprint)));
  return matches.find((sprint) => sprint.status === "ACTIVE") ?? matches[0] ?? null;
}

/** Sprint liền trước / liền sau (theo ngày bắt đầu) so với sprint đang xem, hoặc so với tuần khi tuần không có sprint. */
export function adjacentSprint(
  sprints: readonly CalendarSprint[],
  current: CalendarSprint | null,
  week: DayRange,
  direction: 1 | -1,
): CalendarSprint | null {
  if (direction === 1) {
    const after = current ? current.start : week.to;
    return sprints.find((sprint) => sprint.start > after) ?? null;
  }
  const before = current ? current.start : week.from;
  return [...sprints].reverse().find((sprint) => sprint.start < before) ?? null;
}

const MENU_RANK: Record<CalendarSprintStatus, number> = { ACTIVE: 0, PLANNING: 1, COMPLETED: 2 };

/** Danh sách chọn sprint: đang chạy trước, rồi sắp tới (gần nhất trước), rồi đã xong (mới nhất trước). */
export function sprintMenuOrder(sprints: readonly CalendarSprint[]): CalendarSprint[] {
  return [...sprints].sort((a, b) => {
    const rank = MENU_RANK[a.status] - MENU_RANK[b.status];
    if (rank !== 0) return rank;
    return a.status === "COMPLETED" ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start);
  });
}

/** "13/10 → 26/10". */
export function formatSprintRange(sprint: CalendarSprint, locale: AppLocale = "vi"): string {
  return `${formatDayMonth(sprint.start, locale)} → ${formatDayMonth(sprint.end, locale)}`;
}

export interface SprintSegment {
  sprint: CalendarSprint | null;
  days: Ymd[];
}

/** Gom các ngày hiển thị liên tiếp cùng sprint (hàng "Sprint" trên đầu lưới tuần). */
export function sprintSegments(days: readonly Ymd[], sprints: readonly CalendarSprint[]): SprintSegment[] {
  const segments: SprintSegment[] = [];
  for (const day of days) {
    const sprint = sprintAt(sprints, day);
    const last = segments[segments.length - 1];
    if (last && last.sprint?.id === sprint?.id) segments[segments.length - 1] = { ...last, days: [...last.days, day] };
    else segments.push({ sprint, days: [day] });
  }
  return segments;
}

/** Ngày mà sprint đổi so với ngày hiển thị trước nó (sprint bắt đầu / kết thúc giữa tuần) → vẽ vạch ranh giới bên trái. */
export function sprintBoundaryDays(segments: readonly SprintSegment[]): Set<Ymd> {
  return new Set(segments.slice(1).map((segment) => segment.days[0]));
}
