import type { Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import type { ProgressSource, WeekProgressPoint, WeekTask, WeekTaskKind, WorkWeekView } from "@/lib/work-week/types";

// Calendar → "Tuần làm việc" (docs/calendar/WORK-WEEK.md) — phần THUẦN: % tiến độ, lý do việc có trong tuần, đường tiến độ
// theo ngày, tổng tuần. Có test (progress.test.ts). Không import server.

export const PERCENT_MIN = 0;
export const PERCENT_MAX = 100;

/** Khoá của 1 việc trong bảng snapshot: "w:<workItemId>" · "s:<subtaskId>". */
export function snapshotKey(kind: WeekTaskKind, id: string): string {
  return `${kind === "item" ? "w" : "s"}:${id}`;
}

export function parseSnapshotKey(key: string): { kind: WeekTaskKind; id: string } | null {
  const match = /^([ws]):(.+)$/.exec(key);
  if (!match) return null;
  return { kind: match[1] === "w" ? "item" : "subtask", id: match[2] };
}

/** % nhập tay: số hữu hạn → làm tròn, kẹp 0..100. Không phải số → null (không hợp lệ). */
export function normalizePercent(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(PERCENT_MAX, Math.max(PERCENT_MIN, Math.round(value)));
}

/** % của 1 subtask trong checklist: Xong = 100, còn lại = % tự cập nhật (chưa có → 0). */
export function subtaskPercent(status: string, progress: number | null | undefined): number {
  if (status === "DONE") return PERCENT_MAX;
  return normalizePercent(progress) ?? 0;
}

/** Trọng số giờ ước tính: số hữu hạn > 0, còn lại (trống / 0 / âm / NaN) = 0 = không tính (QMSDEV-55). */
export function positiveWeight(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Trung bình có trọng số giờ; chỉ phần tử có giờ > 0. Không phần tử nào có giờ → trung bình cộng như cũ (QMSDEV-55 G2). */
export function weightedAverage(values: readonly number[], weights?: readonly (number | null | undefined)[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  let total = 0;
  if (weights) {
    values.forEach((value, i) => {
      const w = positiveWeight(weights[i]);
      sum += value * w;
      total += w;
    });
  }
  if (total > 0) return sum / total;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** % việc cha theo checklist = trung bình % các subtask, có trọng số giờ ước tính subtask (QMSDEV-55); không subtask nào
 *  có giờ → TRUNG BÌNH CỘNG (owner 2026-10-23: subtask đang làm dở cũng tính). */
export function checklistPercent(
  items: readonly { status: string; progress: number | null | undefined; estimate?: number | null }[],
): number | null {
  if (items.length === 0) return null;
  return Math.round(
    weightedAverage(
      items.map((item) => subtaskPercent(item.status, item.progress)),
      items.map((item) => item.estimate),
    ),
  );
}

export interface ProgressInput {
  /** Checklist (subtask) của việc — null / total 0 = không có checklist. `percents` = % từng subtask (có → lấy trung bình,
   *  không → done ÷ total). */
  checklist: { done: number; total: number; percents?: readonly number[]; weights?: readonly (number | null | undefined)[] } | null;
  /** % nhập tay (null = chưa cập nhật). */
  manual: number | null;
  status: string;
}

/**
 * % tiến độ (docs §Cách tính): có checklist → trung bình % các subtask (Xong = 100) · không → % nhập tay · không có → DONE = 100, khác = 0.
 * Việc đã DONE (không checklist) luôn 100 — % tay cũ không kéo lùi việc đã xong.
 */
export function resolveProgress(input: ProgressInput): { progress: number; source: ProgressSource } {
  const { checklist, manual, status } = input;
  if (checklist && checklist.total > 0) {
    const { percents, weights } = checklist;
    const progress = percents && percents.length > 0
      ? Math.round(weightedAverage(percents, weights))
      : Math.round((checklist.done / checklist.total) * 100);
    return { progress, source: "checklist" };
  }
  if (status === "DONE") return { progress: PERCENT_MAX, source: "status" };
  if (manual !== null) return { progress: normalizePercent(manual) ?? 0, source: "manual" };
  return { progress: 0, source: "status" };
}

/** Đầu vào % của 1 việc trên lưới Lịch (chip hạn chót / khối): subtask → không có `subtasks`. */
export interface TaskPercentInput {
  status: string;
  /** % tự cập nhật (null = chưa cập nhật). */
  manual: number | null;
  /** Subtask của work item (checklist) — rỗng / thiếu = không có checklist. */
  subtasks?: readonly { status: string; progress: number | null | undefined; estimate?: number | null }[] | null;
}

/** % hiện trên chip hạn chót / khối của Lịch — cùng cách tính với Công việc tuần (resolveProgress). */
export function taskPercent(input: TaskPercentInput): number {
  const fromChecklist = input.subtasks ? checklistPercent(input.subtasks) : null;
  if (fromChecklist !== null) return fromChecklist;
  return resolveProgress({ checklist: null, manual: input.manual, status: input.status }).progress;
}

// ---------- Việc nào thuộc tuần ----------

export type WeekReason = WeekTask["reasons"][number];

export interface WeekReasonInput {
  /** Có khối thời gian (của người đó) gắn việc trong tuần. */
  scheduled: boolean;
  deadline: Ymd | null;
  /** Việc (subtask: việc cha) thuộc sprint của tuần (weekSprintWhere) — chế độ "all" của Công việc tuần: sprint đang chạy. */
  inSprint: boolean;
  status: string;
  /** Chuyển sang DONE trong tuần. */
  doneInWeek: boolean;
}

/** Lý do việc có trong tuần [weekStart, weekStart + 6]; rỗng = không thuộc tuần. */
export function weekReasons(input: WeekReasonInput, weekStart: Ymd, weekEnd: Ymd): WeekReason[] {
  const reasons: WeekReason[] = [];
  if (input.scheduled) reasons.push("scheduled");
  if (input.deadline !== null && input.deadline >= weekStart && input.deadline <= weekEnd) reasons.push("deadline");
  if (input.inSprint && !isClosedStatus(input.status)) reasons.push("sprint");
  if (input.doneInWeek && input.status === "DONE") reasons.push("done");
  return reasons;
}

/** Thứ tự hiển thị: chưa xong trước → hạn chót sớm (không hạn xếp cuối) → mã việc → tên. */
export function compareWeekTasks(
  a: Pick<WeekTask, "status" | "deadline" | "key" | "title">,
  b: Pick<WeekTask, "status" | "deadline" | "key" | "title">,
): number {
  const doneA = a.status === "DONE" ? 1 : 0;
  const doneB = b.status === "DONE" ? 1 : 0;
  if (doneA !== doneB) return doneA - doneB;
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  const byKey = a.key.localeCompare(b.key, "en", { numeric: true });
  return byKey !== 0 ? byKey : a.title.localeCompare(b.title, "vi");
}

// ---------- Đường tiến độ theo ngày ----------

export interface SnapshotPoint {
  date: Ymd;
  percent: number;
}

export interface HistoryInput {
  days: readonly Ymd[];
  today: Ymd;
  /** Snapshot của việc (mọi ngày đọc được, gồm trước tuần — để nối tiếp). */
  snapshots: readonly SnapshotPoint[];
  /** % hiện tại — dùng cho điểm hôm nay. */
  livePercent: number;
  /** Giây đã làm trước ngày đầu tuần. */
  spentBeforeSeconds: number;
  /** Giây đã làm từng ngày trong tuần (đã cắt tại "bây giờ"). */
  spentDaySeconds: ReadonlyMap<Ymd, number>;
}

/**
 * 7 điểm T2 → CN: % = snapshot ngày đó, không có thì nối tiếp số gần nhất trước đó (chưa có số nào → null); hôm nay = %
 * hiện tại; ngày tương lai = null. Giờ đã làm = cộng dồn tới hết ngày (phút, làm tròn xuống); tương lai = null.
 */
export function buildHistory(input: HistoryInput): WeekProgressPoint[] {
  const sorted = [...input.snapshots].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let cursor = 0;
  let lastPercent: number | null = null;
  let spentSeconds = Math.max(0, input.spentBeforeSeconds);
  return input.days.map((day) => {
    while (cursor < sorted.length && sorted[cursor].date <= day) {
      lastPercent = sorted[cursor].percent;
      cursor += 1;
    }
    if (day > input.today) return { date: day, percent: null, spentMinutes: null };
    spentSeconds += Math.max(0, input.spentDaySeconds.get(day) ?? 0);
    const percent = day === input.today ? input.livePercent : lastPercent;
    return { date: day, percent, spentMinutes: Math.floor(spentSeconds / 60) };
  });
}

export interface StartPercentInput {
  status: string;
  /** % hiện tại. */
  progress: number;
  /** Lần chuyển sang DONE gần nhất (lịch sử trạng thái; subtask / không có log → null). */
  doneAt: Date | null;
  /** Lần sửa cuối của việc (việc có checklist: tính cả subtask). */
  changedAt: Date;
  /** % ở snapshot gần nhất trước tuần (null = chưa chụp). */
  snapshotPercent: number | null;
}

/**
 * % lúc vào tuần (mốc của % tuần — burndown.ts). Ưu tiên dữ liệu chính xác, snapshot (có thể cũ nhiều ngày) đứng sau:
 * xong trước T2 → 100 · không ai sửa từ trước T2 → % hiện tại · còn lại → snapshot gần nhất trước tuần, chưa có → 0.
 */
export function weekStartPercent(input: StartPercentInput, weekFrom: Date): number {
  if (input.status === "DONE" && (input.doneAt ?? input.changedAt) < weekFrom) return PERCENT_MAX;
  if (input.changedAt < weekFrom) return input.progress;
  return input.snapshotPercent ?? 0;
}

// ---------- Tổng tuần ----------

export interface SummaryTask {
  status: string;
  progress: number;
  estimateMinutes: number | null;
  /** Phút đã làm tính vào tổng (việc cha: chỉ phần khối không gắn subtask có trong danh sách — tránh cộng 2 lần). */
  summarySpentMinutes: number;
}

export function summarizeWeek(tasks: readonly SummaryTask[]): WorkWeekView["summary"] {
  const done = tasks.filter((task) => task.status === "DONE").length;
  const avgProgress =
    tasks.length === 0 ? null : Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / tasks.length);
  return {
    tasks: tasks.length,
    done,
    avgProgress,
    estimateMinutes: tasks.reduce((sum, task) => sum + (task.estimateMinutes ?? 0), 0),
    spentMinutes: tasks.reduce((sum, task) => sum + Math.max(0, task.summarySpentMinutes), 0),
  };
}
