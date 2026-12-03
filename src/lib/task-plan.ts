import { addDays, dayOfWeek, isYmd, MIN_BLOCK_MINUTES, MINUTES_PER_DAY, SNAP_MINUTES, type Ymd } from "@/lib/calendar-time";
import { DEFAULT_WORK_SCHEDULE, toMinutes, type WorkSchedule } from "@/lib/work-schedule";

// Chia kế hoạch của 1 việc (mục "Kế hoạch" trong panel work item / subtask — src/components/spaces/task-plan-section.tsx):
// N khung giờ, tổng = Estimate, rải đều các ngày làm việc từ Start Date → Due Date; trong ngày xếp nối tiếp từ giờ vào
// làm, khung không vừa buổi sáng thì sang sau nghỉ trưa. Cho phép trùng giờ với lịch khác (chỉ là gợi ý ban đầu — người
// dùng sửa từng khung sau). THUẦN (client + node:test).

/** Số khung giờ tối đa của 1 lần tạo kế hoạch. */
export const TASK_PLAN_MAX_SLOTS = 20;
/** Khoảng ngày dài nhất được rải (Start → Due dài hơn thì cắt). */
const PLAN_MAX_DAYS = 60;
/** Không có Estimate → mỗi khung dài ngần này phút. */
const NO_ESTIMATE_SLOT_MINUTES = 60;

export interface PlannedSlot {
  date: Ymd;
  /** Phút trong ngày (giờ VN). */
  startMin: number;
  endMin: number;
}

/**
 * Ngày được rải: Start → Due (thiếu 1 đầu → chỉ ngày còn lại; thiếu cả 2 → `today`), bỏ ngày nghỉ — khoảng toàn ngày
 * nghỉ thì giữ nguyên.
 */
export function planDays(startDate: string, deadline: string, today: Ymd, workDays: readonly number[]): Ymd[] {
  const from = isYmd(startDate) ? startDate : isYmd(deadline) ? deadline : today;
  const to = isYmd(deadline) && deadline >= from ? deadline : from;
  const days: Ymd[] = [];
  for (let day = from; day <= to && days.length < PLAN_MAX_DAYS; day = addDays(day, 1)) days.push(day);
  const working = days.filter((day) => workDays.includes(dayOfWeek(day)));
  return working.length > 0 ? working : days;
}

/** Chia `totalMinutes` thành `count` khung bội số 15 phút (≥ 15), phần dư dồn cho các khung đầu. */
export function splitMinutes(totalMinutes: number, count: number): number[] {
  const total = Math.max(MIN_BLOCK_MINUTES * count, Math.round(totalMinutes / SNAP_MINUTES) * SNAP_MINUTES);
  const base = Math.max(MIN_BLOCK_MINUTES, Math.floor(total / count / SNAP_MINUTES) * SNAP_MINUTES);
  let extra = total - base * count;
  return Array.from({ length: count }, () => {
    const bonus = extra >= SNAP_MINUTES ? SNAP_MINUTES : 0;
    extra -= bonus;
    return Math.min(base + bonus, MINUTES_PER_DAY);
  });
}

export function planSlots(input: {
  startDate: string;
  deadline: string;
  /** Giờ; null / ≤ 0 → mỗi khung 1 giờ. */
  estimateHours: number | null;
  count: number;
  today: Ymd;
  schedule?: WorkSchedule;
}): PlannedSlot[] {
  const schedule = input.schedule ?? DEFAULT_WORK_SCHEDULE;
  const count = Math.min(TASK_PLAN_MAX_SLOTS, Math.max(1, Math.floor(input.count)));
  const total = input.estimateHours && input.estimateHours > 0 ? input.estimateHours * 60 : count * NO_ESTIMATE_SLOT_MINUTES;
  const durations = splitMinutes(total, count);
  const days = planDays(input.startDate, input.deadline, input.today, schedule.workDays);
  const workStart = toMinutes(schedule.start);
  const lunchStart = toMinutes(schedule.lunchStart);
  const lunchEnd = toMinutes(schedule.lunchEnd);
  const cursors = new Map<Ymd, number>();

  return durations.map((minutes, index) => {
    const date = days[Math.floor((index * days.length) / count)];
    let start = cursors.get(date) ?? workStart;
    if (start >= lunchStart && start < lunchEnd) start = lunchEnd;
    // Không vừa buổi sáng (mà vừa 1 buổi sáng trọn) → sang sau nghỉ trưa.
    else if (start < lunchStart && start + minutes > lunchStart && minutes <= lunchStart - workStart) start = lunchEnd;
    start = Math.min(start, MINUTES_PER_DAY - minutes);
    cursors.set(date, start + minutes);
    return { date, startMin: start, endMin: start + minutes };
  });
}
