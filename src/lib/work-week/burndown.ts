import type { Ymd } from "@/lib/calendar-time";
import { DEFAULT_WORK_DAYS, isWorkingDay, parseWorkDays, type WorkCalendar } from "@/lib/calendar-periods";
import { positiveWeight } from "@/lib/work-week/progress";
import type { WeekTask } from "@/lib/work-week/types";

// Calendar → "Công việc tuần": % cả tuần của 1 người + burndown theo ngày (owner 2026-10-25: "trong tuần là 100%, đang ở 34%";
// US có 3 subtask 100 / 50 / 50 → US = trung bình). THUẦN — test: burndown.test.ts.
// Chỉ tính PHẦN LÀM TRONG TUẦN (owner 2026-11-02: "mới bắt đầu tuần mà có người chạy rồi"): mốc = % lúc vào tuần
// (`startPercent`); % tuần của 1 việc = phần đã làm ÷ phần còn lại lúc vào tuần. Việc xong từ trước tuần không tính.

const DEFAULT_CALENDAR: WorkCalendar = parseWorkDays(DEFAULT_WORK_DAYS);

/** Đơn vị tính % tuần: bỏ subtask khi việc cha cũng nằm trong tuần (% việc cha đã là trung bình các subtask). */
export function weekUnits<T extends Pick<WeekTask, "kind" | "id" | "parent">>(tasks: readonly T[]): T[] {
  const items = new Set(tasks.filter((t) => t.kind === "item").map((t) => t.id));
  return tasks.filter((t) => !(t.kind === "subtask" && t.parent && items.has(t.parent.id)));
}

type WorkTask = Pick<WeekTask, "kind" | "id" | "parent" | "progress" | "startPercent"> & { weightMinutes?: number };

/** Mốc của tuần: % lúc vào tuần, nhưng không cao hơn % hiện tại (mở lại / hạ % → phần phải làm tính từ % hiện tại). */
function baseOf(task: Pick<WeekTask, "progress" | "startPercent">): number {
  return Math.min(task.startPercent, task.progress);
}

/** Đơn vị tính % tuần (weekUnits) bỏ việc đã xong từ trước tuần — không còn gì phải làm trong tuần. */
export function weekWorkUnits<T extends WorkTask>(tasks: readonly T[]): T[] {
  return weekUnits(tasks).filter((t) => baseOf(t) < 100);
}

/** % phần việc của tuần đã làm khi việc đạt `percent` (0–100). */
function weekShare(task: Pick<WeekTask, "progress" | "startPercent">, percent: number): number {
  const base = baseOf(task);
  return Math.min(100, Math.max(0, ((percent - base) / (100 - base)) * 100));
}

/** Trọng số mỗi đơn vị theo giờ ước tính; việc không giờ = 0 (không tính). Không đơn vị nào có giờ → mọi việc nặng bằng nhau (G1). */
function weightsOf(units: readonly Pick<WorkTask, "weightMinutes">[]): number[] {
  const raw = units.map((t) => positiveWeight(t.weightMinutes));
  return raw.some((w) => w > 0) ? raw : raw.map(() => 1);
}

/** Tổng giờ ước tính (trọng số) của 1 người trong tuần — 0 = không việc nào nhập giờ. Dùng gộp TB đội. */
export function weekWeight(tasks: readonly WorkTask[]): number {
  return weekWorkUnits(tasks).reduce((s, t) => s + positiveWeight(t.weightMinutes), 0);
}

/** % hoàn thành cả tuần = trung bình có trọng số giờ ước tính của phần làm trong tuần (null = tuần không có việc phải làm). */
export function weekPercent(tasks: readonly WorkTask[]): number | null {
  const units = weekWorkUnits(tasks);
  if (units.length === 0) return null;
  const weights = weightsOf(units);
  const total = weights.reduce((s, w) => s + w, 0);
  return Math.round(units.reduce((sum, t, i) => sum + weekShare(t, t.progress) * weights[i], 0) / total);
}

export interface BurndownPoint {
  date: Ymd;
  /** % CÒN LẠI cuối ngày (100 − % xong); null = ngày chưa tới. */
  remaining: number | null;
  /** % còn lại theo nhịp: giảm đều qua các ngày làm việc, về 0 ở ngày làm việc cuối tuần. */
  ideal: number;
}

export interface WeekBurndown {
  points: BurndownPoint[];
  /** % đã xong (hiện tại). */
  done: number | null;
  /** % nên xong tới hết hôm nay theo nhịp (null = tuần chưa tới). */
  expected: number | null;
}

type BurndownTask = WorkTask & Pick<WeekTask, "history">;

/** % phần việc của tuần đã làm cuối ngày `i`: hôm nay = % hiện tại · ngày qua = điểm lịch sử (chưa có số → vẫn ở mốc). */
function shareAt(task: BurndownTask, i: number, isToday: boolean): number {
  if (isToday) return weekShare(task, task.progress);
  const percent = task.history[i]?.percent;
  return percent == null ? 0 : weekShare(task, percent);
}

export function weekBurndown(tasks: readonly BurndownTask[], days: readonly Ymd[], today: Ymd, cal: WorkCalendar = DEFAULT_CALENDAR): WeekBurndown {
  const units = weekWorkUnits(tasks);
  const weights = weightsOf(units);
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  const working = days.map((d) => isWorkingDay(d, cal));
  const totalWorking = working.filter(Boolean).length || days.length;
  let passed = 0;
  const points = days.map((date, i): BurndownPoint => {
    if (working[i] || totalWorking === days.length) passed += 1;
    const ideal = Math.round(100 - (passed / totalWorking) * 100);
    if (date > today || units.length === 0) return { date, remaining: null, ideal };
    const avg = units.reduce((sum, t, k) => sum + shareAt(t, i, date === today) * weights[k], 0) / totalWeight;
    return { date, remaining: Math.round(100 - avg), ideal };
  });
  const lastPast = [...points].reverse().find((p) => p.date <= today);
  return {
    points,
    done: weekPercent(units),
    expected: lastPast ? 100 - lastPast.ideal : null,
  };
}
