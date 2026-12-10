import { addDays, formatDayMonth, type Ymd } from "@/lib/calendar-time";
import { isoWeekKey, isoWeekNumber } from "@/lib/calendar-periods";
import { weekPercent } from "@/lib/work-week/burndown";
import type { ProgressSource, WeekChecklistItem, WeekTask, WorkWeekView } from "@/lib/work-week/types";
import { EMPTY_UNSCHEDULED, isUnscheduled, type UnscheduledState } from "@/lib/calendar-unscheduled";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";

// Tab "Tuần làm việc" — hàm THUẦN cho UI (sắp xếp, lọc, cập nhật lạc quan, nhãn tuần). Test: work-week-format.test.ts.

export type WeekTaskFilter = "all" | "open" | "overdue" | "unscheduled";

export const WEEK_TASK_FILTERS = (tr: Translate): { key: WeekTaskFilter; label: string }[] => ([
  { key: "all", label: tr("tatCa") },
  { key: "open", label: tr("chuaXong") },
  { key: "overdue", label: tr("quaHan") },
  { key: "unscheduled", label: tr("chuaXepLich") },
]);

/** Thẻ việc thuộc 1 việc của tuần chưa có khối nào (src/lib/calendar-unscheduled.ts — subtask tính qua việc cha). */
export function isWeekTaskUnscheduled(task: WeekTask, state: UnscheduledState): boolean {
  return isUnscheduled(state, { kind: task.kind, id: task.id, parentId: task.parent?.id });
}

export const QUICK_PERCENTS = [0, 25, 50, 75, 100] as const;

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Việc đã xong: trạng thái DONE hoặc đạt 100%. */
export function isTaskDone(task: Pick<WeekTask, "status" | "progress">): boolean {
  return task.status === "DONE" || task.progress >= 100;
}

/** Quá hạn: có hạn chót trước hôm nay và chưa xong. */
export function isTaskOverdue(task: Pick<WeekTask, "status" | "progress" | "deadline">, today: Ymd): boolean {
  return !!task.deadline && task.deadline < today && !isTaskDone(task);
}

/** Sắp: chưa xong trước → theo hạn chót (không hạn xuống cuối) → mã việc. */
export function sortWeekTasks(tasks: readonly WeekTask[]): WeekTask[] {
  return [...tasks].sort((a, b) => {
    const doneDiff = Number(isTaskDone(a)) - Number(isTaskDone(b));
    if (doneDiff !== 0) return doneDiff;
    if (a.deadline !== b.deadline) {
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return a.deadline < b.deadline ? -1 : 1;
    }
    return a.key.localeCompare(b.key, "vi", { numeric: true });
  });
}

export function filterWeekTasks(
  tasks: readonly WeekTask[],
  filter: WeekTaskFilter,
  today: Ymd,
  unscheduled: UnscheduledState = EMPTY_UNSCHEDULED,
): WeekTask[] {
  if (filter === "open") return tasks.filter((t) => !isTaskDone(t));
  if (filter === "overdue") return tasks.filter((t) => isTaskOverdue(t, today));
  if (filter === "unscheduled") return tasks.filter((t) => isWeekTaskUnscheduled(t, unscheduled));
  return [...tasks];
}

export const PROGRESS_SOURCE_LABEL = (tr: Translate): Record<ProgressSource, string> => ({
  checklist: tr("danhSachKiemTra"),
  manual: tr("tuCapNhat"),
  status: tr("theoTrangThai"),
});

/** "Checklist 3/5" · "Tự cập nhật" · "Theo trạng thái". */
export function progressSourceText(tr: Translate, task: Pick<WeekTask, "progressSource" | "checklist">): string {
  if (task.progressSource === "checklist" && task.checklist) return `Checklist ${task.checklist.done}/${task.checklist.total}`;
  return PROGRESS_SOURCE_LABEL(tr)[task.progressSource];
}

export const REASON_LABEL = (tr: Translate): Record<WeekTask["reasons"][number], string> => ({
  scheduled: tr("coLich"),
  deadline: tr("hanTrongTuan"),
  sprint: tr("sprintDangChay"),
  done: tr("xongTrongTuan"),
});

/** "Tuần 45 · 3/11 – 9/11". */
export function weekLabel(tr: Translate, weekStart: Ymd, locale: AppLocale): string {
  return tr("tuan", {
    value: isoWeekNumber(isoWeekKey(weekStart)),
    value2: formatDayMonth(weekStart, locale),
    value3: formatDayMonth(addDays(weekStart, 6), locale),
  });
}

/** Ghi % của hôm nay vào đường tiến độ (chỉ khi hôm nay thuộc tuần). */
function withTodayPoint(task: WeekTask, today: Ymd, percent: number): WeekTask["history"] {
  return task.history.map((p) => (p.date === today ? { ...p, percent } : p));
}

/** Đặt % tay (lạc quan) — việc không có checklist. */
export function applyManualProgress(task: WeekTask, percent: number, today: Ymd): WeekTask {
  const value = clampPercent(percent);
  return {
    ...task,
    progress: value,
    manualProgress: value,
    progressSource: "manual",
    history: withTodayPoint(task, today, value),
  };
}

/** Tick / bỏ tick 1 mục checklist (lạc quan) → tính lại done/total và %. */
export function applyChecklistToggle(task: WeekTask, itemId: string, done: boolean, today: Ymd): WeekTask {
  if (!task.checklistItems.some((c) => c.id === itemId)) return task;
  // Tick = 100%; bỏ tick tạm về 0 (server tính lại từ % tự cập nhật khi tải lại).
  const checklistItems: WeekChecklistItem[] = task.checklistItems.map((c) => (c.id === itemId ? { ...c, done, progress: done ? 100 : 0 } : c));
  return withChecklistItems(task, checklistItems, today);
}

/** % việc cha theo checklist = trung bình % các subtask (như server — src/lib/work-week/progress.ts). */
function withChecklistItems(task: WeekTask, checklistItems: WeekChecklistItem[], today: Ymd): WeekTask {
  const total = checklistItems.length;
  const doneCount = checklistItems.filter((c) => c.done).length;
  const progress = total > 0 ? Math.round(checklistItems.reduce((sum, c) => sum + c.progress, 0) / total) : task.progress;
  return {
    ...task,
    checklistItems,
    checklist: { done: doneCount, total },
    progress,
    progressSource: "checklist",
    history: withTodayPoint(task, today, progress),
  };
}

/** Subtask là 1 việc trong tuần và vừa được tick từ checklist của việc cha → đổi trạng thái của chính nó. */
export function applySubtaskStatus(task: WeekTask, done: boolean, today: Ymd): WeekTask {
  if (task.progressSource !== "status") return { ...task, status: done ? "DONE" : "TODO" };
  const progress = done ? 100 : 0;
  return { ...task, status: done ? "DONE" : "TODO", progress, history: withTodayPoint(task, today, progress) };
}

/** Đặt % 1 subtask (lạc quan): mục checklist của việc cha + chính subtask nếu nằm trong tuần. Subtask đã Xong giữ 100. */
export function applyChecklistProgress(tasks: readonly WeekTask[], subtaskId: string, percent: number, today: Ymd): WeekTask[] {
  return tasks.map((t) => {
    if (t.kind === "subtask" && t.id === subtaskId) return applyManualProgress(t, percent, today);
    if (t.kind !== "item" || !t.checklistItems.some((c) => c.id === subtaskId)) return t;
    const items = t.checklistItems.map((c) => (c.id === subtaskId && !c.done ? { ...c, progress: percent } : c));
    return withChecklistItems(t, items, today);
  });
}

/** Áp 1 lần tick checklist lên toàn bộ danh sách việc (việc cha + chính subtask nếu nằm trong tuần). */
export function applyChecklistToTasks(tasks: readonly WeekTask[], itemId: string, done: boolean, today: Ymd): WeekTask[] {
  return tasks.map((t) => {
    if (t.kind === "subtask" && t.id === itemId) return applySubtaskStatus(t, done, today);
    return t.kind === "item" ? applyChecklistToggle(t, itemId, done, today) : t;
  });
}

/** Tóm tắt hiển thị: % cả tuần tính lại từ danh sách (sau cập nhật lạc quan) — subtask có việc cha trong tuần không tính lại. */
export function liveSummary(view: Pick<WorkWeekView, "summary" | "tasks">): WorkWeekView["summary"] {
  const { tasks, summary } = view;
  const avgProgress = weekPercent(tasks);
  const done = tasks.filter(isTaskDone).length;
  return { ...summary, tasks: tasks.length, done, avgProgress };
}

/** Giờ đã làm theo từng ngày (từ phút cộng dồn) — null với ngày chưa có số. */
export function dailySpentMinutes(history: readonly WeekTask["history"][number][]): (number | null)[] {
  let prev = 0;
  return history.map((p) => {
    if (p.spentMinutes === null) return null;
    const delta = Math.max(0, p.spentMinutes - prev);
    prev = p.spentMinutes;
    return delta;
  });
}
