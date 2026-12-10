import { addDays, vnYmd, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";

// "Chưa xếp lịch" (owner 2026-10-28: "US hay Task nào chưa sắp xếp fill vào calendar sẽ có báo hiệu") — quy tắc THUẦN,
// dùng chung cho Lịch cá nhân (chip hạn chót, panel "Việc cần làm", bộ đếm trên thanh công cụ) và tab "Công việc tuần".
// Test: calendar-unscheduled.test.ts.
//
// Quy tắc cho tuần W của 1 người:
//  - KẾ HOẠCH tuần = việc của tab "Công việc tuần" (work item không Epic / Deal + subtask người đó là PIC) CHƯA XONG và có
//    trong tuần vì HẠN CHÓT trong tuần hoặc SPRINT đang chạy. (Việc chỉ có mặt vì "đã có lịch" thì đã xếp; "xong trong
//    tuần" thì xong rồi.)
//  - Đơn vị đếm = US / Task. Subtask tính qua việc cha: việc cha có trong kế hoạch → subtask gộp vào việc cha (không đếm
//    riêng); việc cha xếp lịch được tính khi có khối gắn chính nó HOẶC bất kỳ subtask nào của nó (khối subtask luôn mang
//    workItemId = việc cha). Subtask mà việc cha không thuộc kế hoạch (việc cha giao người khác) → tự là 1 đơn vị, chỉ
//    tính khối gắn đúng subtask đó.
//  - Khối tính là "đã xếp" khi nằm trên lịch của CHÍNH người đó (chủ khối, như tab Công việc tuần) và bắt đầu trong tuần W.
//  - Chỉ cảnh báo cho tuần chưa qua hết (tuần đang chạy / tương lai) — tuần đã qua không còn gì để xếp.

export type PlanTaskKind = "item" | "subtask";

/** 1 việc trong kế hoạch tuần (đã lọc: chưa xong, có hạn chót trong tuần / thuộc sprint đang chạy). */
export interface PlanTaskRef {
  kind: PlanTaskKind;
  id: string;
  /** Subtask → id việc cha; work item → null. */
  parentId: string | null;
}

/** Đã có khối trong tuần: work item (gồm khối của subtask — mang id việc cha) · subtask (khối gắn đúng subtask). */
export interface ScheduleSignals {
  items: ReadonlySet<string>;
  subtasks: ReadonlySet<string>;
}

export interface UnscheduledState {
  /** Mọi đơn vị của kế hoạch tuần ("item:<id>" · "subtask:<id>"). */
  units: ReadonlySet<string>;
  /** Đơn vị chưa có khối nào trong tuần. */
  unscheduled: ReadonlySet<string>;
}

/** Tham chiếu 1 việc đang hiện trên UI (chip hạn chót, dòng việc, thẻ công việc tuần). */
export interface TaskRefLike {
  kind?: PlanTaskKind | null;
  id: string;
  /** Subtask → id việc cha. */
  parentId?: string | null;
}

/** Khối tối thiểu để suy ra "đã xếp" (TimeBlockItem thoả kiểu này). */
export interface BlockLinkLike {
  startAt: string;
  user: { id: string };
  workItem: { id: string } | null;
  subtask?: { id: string } | null;
}

export const EMPTY_UNSCHEDULED: UnscheduledState = { units: new Set(), unscheduled: new Set() };

export const unitKey = (kind: PlanTaskKind, id: string): string => `${kind}:${id}`;

/** Tuần [weekStart, weekStart + 6] chưa qua hết so với hôm nay (giờ VN) → còn xếp lịch được. */
export function isPlanningWeek(weekStart: Ymd, today: Ymd): boolean {
  return addDays(weekStart, 6) >= today;
}

/** Tín hiệu "đã xếp" từ các khối đang có trên lịch: chỉ khối của `personId`, bắt đầu trong tuần `weekStart`. */
export function signalsFromBlocks(blocks: readonly BlockLinkLike[], personId: string, weekStart: Ymd): ScheduleSignals {
  const weekEnd = addDays(weekStart, 6);
  const items = new Set<string>();
  const subtasks = new Set<string>();
  for (const block of blocks) {
    if (block.user.id !== personId) continue;
    const day = vnYmd(new Date(block.startAt));
    if (day < weekStart || day > weekEnd) continue;
    if (block.workItem) items.add(block.workItem.id);
    if (block.subtask) subtasks.add(block.subtask.id);
  }
  return { items, subtasks };
}

/** Đơn vị đếm của 1 việc trong kế hoạch: subtask có việc cha trong kế hoạch → gộp vào việc cha. */
function planUnit(task: PlanTaskRef, plannedItems: ReadonlySet<string>): { kind: PlanTaskKind; id: string } {
  if (task.kind === "subtask" && task.parentId && plannedItems.has(task.parentId)) return { kind: "item", id: task.parentId };
  return { kind: task.kind, id: task.id };
}

/** Đơn vị nào của kế hoạch tuần chưa có khối trong tuần. */
export function computeUnscheduled(plan: readonly PlanTaskRef[], signals: ScheduleSignals): UnscheduledState {
  const plannedItems = new Set(plan.flatMap((task) => (task.kind === "item" ? [task.id] : [])));
  const units = new Set<string>();
  const unscheduled = new Set<string>();
  for (const task of plan) {
    const unit = planUnit(task, plannedItems);
    const key = unitKey(unit.kind, unit.id);
    if (units.has(key)) continue;
    units.add(key);
    const scheduled = unit.kind === "item" ? signals.items.has(unit.id) : signals.subtasks.has(unit.id);
    if (!scheduled) unscheduled.add(key);
  }
  return { units, unscheduled };
}

/** Đơn vị của kế hoạch mà 1 việc trên UI thuộc về (null = không thuộc kế hoạch tuần). */
export function unitOf(state: UnscheduledState, ref: TaskRefLike): string | null {
  const kind = ref.kind ?? "item";
  if (kind === "subtask" && ref.parentId) {
    const parent = unitKey("item", ref.parentId);
    if (state.units.has(parent)) return parent;
  }
  const own = unitKey(kind, ref.id);
  return state.units.has(own) ? own : null;
}

/** Việc trên UI thuộc 1 đơn vị CHƯA xếp lịch (subtask của việc cha chưa xếp → cũng tính). */
export function isUnscheduled(state: UnscheduledState, ref: TaskRefLike): boolean {
  const unit = unitOf(state, ref);
  return unit !== null && state.unscheduled.has(unit);
}

/** Chính việc này là 1 đơn vị chưa xếp (không tính qua việc cha) — để chỉ gắn nhãn 1 lần mỗi nhóm. */
export function isOwnUnitUnscheduled(state: UnscheduledState, ref: TaskRefLike): boolean {
  return state.unscheduled.has(unitKey(ref.kind ?? "item", ref.id));
}

// ---------- Từ dữ liệu tab "Công việc tuần" ----------

/** Thẻ việc tối thiểu của tab Công việc tuần (WeekTask thoả kiểu này). */
export interface WeekTaskLike {
  kind: PlanTaskKind;
  id: string;
  parent: { id: string } | null;
  status: string;
  progress: number;
  reasons: readonly string[];
}

/** Xong theo cách tab Công việc tuần hiểu (Xong / Hủy hoặc đạt 100%) — việc Hủy không còn phải lên lịch (OGS-84). */
const isWeekTaskDone = (task: Pick<WeekTaskLike, "status" | "progress">) => isClosedStatus(task.status) || task.progress >= 100;

/** Kế hoạch tuần từ danh sách Công việc tuần: chưa xong + có mặt vì hạn chót trong tuần / sprint đang chạy. */
export function planFromWeekTasks(tasks: readonly WeekTaskLike[]): PlanTaskRef[] {
  return tasks
    .filter((task) => !isWeekTaskDone(task) && task.reasons.some((reason) => reason === "deadline" || reason === "sprint"))
    .map((task) => ({ kind: task.kind, id: task.id, parentId: task.kind === "subtask" ? (task.parent?.id ?? null) : null }));
}

/** "Đã xếp" theo lý do "Có lịch" mà server đã tính (khối của người đó trong tuần). */
export function signalsFromWeekTasks(tasks: readonly WeekTaskLike[]): ScheduleSignals {
  const scheduled = tasks.filter((task) => task.reasons.includes("scheduled"));
  return {
    items: new Set(scheduled.flatMap((task) => (task.kind === "item" ? [task.id] : []))),
    subtasks: new Set(scheduled.flatMap((task) => (task.kind === "subtask" ? [task.id] : []))),
  };
}
