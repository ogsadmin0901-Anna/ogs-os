import { dayOfWeek, formatDayMonth, formatMinutes, type Ymd, weekdayShort } from "@/lib/calendar-time";
import type { ProductWeekBlock, ProductWeekPerson, ProductWeekTask, ProductWeekView } from "@/lib/product-week/types";
import { collectPeople, summarizeProductWeek } from "@/lib/product-week/model";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";

// Tab "Theo sản phẩm" — hàm THUẦN cho UI: gom việc / khối lịch theo người × ngày, sắp việc, lồng subtask dưới việc cha,
// nhãn chip. Test: product-week-model.test.ts.

/** Khoá hàng "Chưa giao" (việc không có người làm). */
export const UNASSIGNED_ROW = "unassigned";

export type TaskTone = "done" | "overdue" | "active";

export const TONE_LABEL = (tr: Translate): Record<TaskTone, string> => ({
  done: tr("daXong"),
  overdue: tr("quaHan"),
  active: tr("dangThucHien"),
});

export const STATUS_LABEL = (tr: Translate): Record<string, string> => ({
  TODO: tr("canLam"),
  IN_PROGRESS: tr("dangLam"),
  IN_REVIEW: tr("choDuyet"),
  DONE: tr("hoanThanh"),
  BLOCKED: tr("biChan"),
  CANCELLED: tr("huy"),
});

export interface BlockChip {
  block: ProductWeekBlock;
  task: ProductWeekTask | null;
  tone: TaskTone | null;
}

export interface DayCell {
  day: Ymd;
  blocks: BlockChip[];
  /** Việc của người này có hạn chót đúng ngày này. */
  deadlines: ProductWeekTask[];
}

export interface PersonRow {
  /** id người, hoặc UNASSIGNED_ROW. */
  key: string;
  person: ProductWeekPerson | null;
  tasks: ProductWeekTask[];
  /** TB % việc của người (subtask có việc cha cùng người không tính lại) — null khi không có việc. */
  avgProgress: number | null;
  cells: DayCell[];
  scheduledMinutes: number;
}

export interface TaskNode {
  task: ProductWeekTask;
  /** Subtask có việc cha nằm trong cùng danh sách. */
  subtasks: ProductWeekTask[];
}

export const taskRef = (t: { kind: "item" | "subtask"; id: string }) => `${t.kind}:${t.id}`;

export function isDone(task: Pick<ProductWeekTask, "status" | "progress">): boolean {
  return task.status === "DONE" || task.progress >= 100;
}

export function taskTone(task: Pick<ProductWeekTask, "status" | "progress" | "overdue">): TaskTone {
  if (isDone(task)) return "done";
  return task.overdue ? "overdue" : "active";
}

export function statusText(tr: Translate, task: Pick<ProductWeekTask, "status">): string {
  return STATUS_LABEL(tr)[task.status] ?? task.status;
}

/** Trung bình % (làm tròn) — subtask có việc cha trong danh sách không tính lại (như summary của server). */
export function averageProgress(tasks: readonly ProductWeekTask[]): number | null {
  const itemIds = new Set(tasks.filter((t) => t.kind === "item").map((t) => t.id));
  const units = tasks.filter((t) => !(t.kind === "subtask" && t.parent && itemIds.has(t.parent.id)));
  if (units.length === 0) return null;
  return Math.round(units.reduce((sum, t) => sum + t.progress, 0) / units.length);
}

/** Chưa xong trước → quá hạn trước → hạn chót tăng dần (không hạn xuống cuối) → mã việc. */
export function compareTasks(a: ProductWeekTask, b: ProductWeekTask): number {
  const doneDiff = Number(isDone(a)) - Number(isDone(b));
  if (doneDiff !== 0) return doneDiff;
  const overdueDiff = Number(b.overdue && !isDone(b)) - Number(a.overdue && !isDone(a));
  if (overdueDiff !== 0) return overdueDiff;
  if (a.deadline !== b.deadline) {
    if (!a.deadline) return 1;
    if (!b.deadline) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  return (a.key ?? a.title).localeCompare(b.key ?? b.title, "vi", { numeric: true });
}

export function sortTasks(tasks: readonly ProductWeekTask[]): ProductWeekTask[] {
  return [...tasks].sort(compareTasks);
}

/** Lồng subtask dưới việc cha khi cả hai có trong danh sách; subtask mồ côi đứng riêng. Đã sắp theo compareTasks. */
export function nestTasks(tasks: readonly ProductWeekTask[]): TaskNode[] {
  const itemIds = new Set(tasks.filter((t) => t.kind === "item").map((t) => t.id));
  const children = new Map<string, ProductWeekTask[]>();
  const roots: ProductWeekTask[] = [];
  for (const t of tasks) {
    const parentId = t.kind === "subtask" ? t.parent?.id : undefined;
    if (parentId && itemIds.has(parentId)) children.set(parentId, [...(children.get(parentId) ?? []), t]);
    else roots.push(t);
  }
  return sortTasks(roots).map((task) => ({
    task,
    subtasks: task.kind === "item" ? sortTasks(children.get(task.id) ?? []) : [],
  }));
}

/** Lọc theo người làm: "all" · UNASSIGNED_ROW · id người. */
export function filterByPerson(tasks: readonly ProductWeekTask[], person: string): ProductWeekTask[] {
  if (person === "all") return [...tasks];
  if (person === UNASSIGNED_ROW) return tasks.filter((t) => !t.assignee);
  return tasks.filter((t) => t.assignee?.id === person);
}

function buildCells(days: readonly Ymd[], blocks: readonly BlockChip[], tasks: readonly ProductWeekTask[]): DayCell[] {
  return days.map((day) => ({
    day,
    blocks: blocks.filter((b) => b.block.day === day).sort((a, b) => a.block.startMin - b.block.startMin || a.block.endMin - b.block.endMin),
    deadlines: sortTasks(tasks.filter((t) => t.deadline === day)),
  }));
}

/**
 * Hàng timeline: mỗi người (view.people, thêm người làm còn thiếu) — việc giao cho họ + khối lịch của họ theo 7 ngày;
 * cuối cùng là "Chưa giao" nếu có việc chưa có người làm. Khối của người không có trong danh sách bị bỏ.
 */
export function buildPersonRows(view: Pick<ProductWeekView, "people" | "tasks" | "blocks" | "days">): PersonRow[] {
  const byRef = new Map(view.tasks.map((t) => [taskRef(t), t]));
  const people: ProductWeekPerson[] = [...view.people];
  const known = new Set(people.map((p) => p.id));
  for (const t of view.tasks) {
    if (t.assignee && !known.has(t.assignee.id)) {
      known.add(t.assignee.id);
      people.push(t.assignee);
    }
  }

  const rows: PersonRow[] = people.map((person) => {
    const tasks = sortTasks(view.tasks.filter((t) => t.assignee?.id === person.id));
    const blocks: BlockChip[] = view.blocks
      .filter((b) => b.userId === person.id)
      .map((block) => {
        const task = block.task ? (byRef.get(taskRef(block.task)) ?? null) : null;
        return { block, task, tone: task ? taskTone(task) : null };
      });
    return {
      key: person.id,
      person,
      tasks,
      avgProgress: averageProgress(tasks),
      cells: buildCells(view.days, blocks, tasks),
      scheduledMinutes: blocks.reduce((sum, b) => sum + Math.max(0, b.block.endMin - b.block.startMin), 0),
    };
  });

  const unassigned = sortTasks(view.tasks.filter((t) => !t.assignee));
  if (unassigned.length > 0) {
    rows.push({
      key: UNASSIGNED_ROW,
      person: null,
      tasks: unassigned,
      avgProgress: averageProgress(unassigned),
      cells: buildCells(view.days, [], unassigned),
      scheduledMinutes: 0,
    });
  }
  return rows;
}

/** "T2 27/10". */
export function dayHeading(day: Ymd, locale: AppLocale): { weekday: string; date: string; long: string } {
  const weekday = weekdayShort(dayOfWeek(day), locale);
  return { weekday, date: formatDayMonth(day, locale), long: `${weekday} ${formatDayMonth(day, locale)}` };
}

export function isWeekend(day: Ymd): boolean {
  const dow = dayOfWeek(day);
  return dow === 0 || dow === 6;
}

/** "09:00–10:30". */
export function compactRange(startMin: number, endMin: number): string {
  return `${formatMinutes(startMin)}–${formatMinutes(endMin)}`;
}

/** Tên hiện trên chip khối lịch: tên việc gắn khối, không có thì tên khối. */
export function blockTitle(chip: BlockChip): string {
  return chip.task?.title ?? chip.block.title;
}

/** "09:00–10:30 · Tên việc · 40%" (khối không gắn việc: không có %). */
export function blockChipLabel(chip: BlockChip): string {
  const parts = [compactRange(chip.block.startMin, chip.block.endMin), blockTitle(chip)];
  if (chip.task) parts.push(`${chip.task.progress}%`);
  return parts.join(" · ");
}

/** Mô tả đầy đủ cho tooltip / trình đọc màn hình. */
export function blockChipDescription(tr: Translate, chip: BlockChip): string {
  const base = blockChipLabel(chip);
  if (!chip.task || !chip.tone) return tr("khoiLichKhongGanViec", { base });
  const key = chip.task.key ? `${chip.task.key} · ` : "";
  return `${key}${base} · ${TONE_LABEL(tr)[chip.tone]} (${statusText(tr, chip.task)})`;
}

/** "Hạn APP-12 Tên việc · Quá hạn". */
export function deadlineDescription(tr: Translate, task: ProductWeekTask): string {
  const key = task.key ? `${task.key} ` : "";
  return tr("han", { key, title: task.title, value: TONE_LABEL(tr)[taskTone(task)], progress: task.progress });
}

/** Work item mở trong side panel khi bấm tên việc (subtask → việc cha) — null khi thiếu space. */
export function taskItemId(task: Pick<ProductWeekTask, "kind" | "id" | "parent" | "spaceId">): string | null {
  if (!task.spaceId) return null;
  return task.kind === "subtask" ? (task.parent?.id ?? task.id) : task.id;
}

/** View có nội dung tuần này không (việc hoặc khối lịch). */
export function hasWeekContent(view: Pick<ProductWeekView, "tasks" | "blocks">): boolean {
  return view.tasks.length > 0 || view.blocks.length > 0;
}

// ---------- Bảng gộp (owner 2026-10-27: "ở trên với ở dưới đều là việc, sao phải có 2 cái") ----------

export interface GanttCell {
  day: Ymd;
  /** Khối lịch gắn ĐÚNG việc này trong ngày (của bất kỳ ai; helper ≠ null khi người làm khối khác người được giao). */
  blocks: (BlockChip & { helper: ProductWeekPerson | null })[];
  /** Ngày hạn chót của việc. */
  deadline: boolean;
}

export interface GanttLine {
  task: ProductWeekTask;
  /** 1 = subtask lồng dưới việc cha. */
  depth: 0 | 1;
  cells: GanttCell[];
}

export interface GanttGroup {
  key: string;
  person: ProductWeekPerson | null;
  taskCount: number;
  avgProgress: number | null;
  scheduledMinutes: number;
  lines: GanttLine[];
}

/** Nhóm theo người (thứ tự buildPersonRows) → mỗi việc 1 dòng (subtask dưới việc cha) + 7 ô: khối lịch của việc + cờ hạn. */
export function buildGanttGroups(view: Pick<ProductWeekView, "people" | "tasks" | "blocks" | "days">): GanttGroup[] {
  const peopleById = new Map<string, ProductWeekPerson>(view.people.map((p) => [p.id, p]));
  for (const t of view.tasks) if (t.assignee) peopleById.set(t.assignee.id, t.assignee);
  const blocksByTask = new Map<string, ProductWeekBlock[]>();
  for (const b of view.blocks) {
    if (!b.task) continue;
    const key = taskRef(b.task);
    blocksByTask.set(key, [...(blocksByTask.get(key) ?? []), b]);
  }
  const lineOf = (task: ProductWeekTask, depth: 0 | 1): GanttLine => {
    const blocks = blocksByTask.get(taskRef(task)) ?? [];
    const tone = taskTone(task);
    return {
      task,
      depth,
      cells: view.days.map((day) => ({
        day,
        blocks: blocks
          .filter((b) => b.day === day)
          .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
          .map((block) => ({
            block,
            task,
            tone,
            helper: block.userId !== task.assignee?.id ? (peopleById.get(block.userId) ?? null) : null,
          })),
        deadline: task.deadline === day,
      })),
    };
  };
  return buildPersonRows(view)
    .filter((row) => row.tasks.length > 0)
    .map((row) => ({
      key: row.key,
      person: row.person,
      taskCount: row.tasks.length,
      avgProgress: row.avgProgress,
      scheduledMinutes: row.scheduledMinutes,
      lines: nestTasks(row.tasks).flatMap((node) => [lineOf(node.task, 0), ...node.subtasks.map((s) => lineOf(s, 1))]),
    }));
}

// ---------- Lọc theo người (owner 2026-10-28: "Tab theo sản phẩm làm để có thể filter theo từng người") ----------

/** Giá trị lọc "Tất cả" (URL không có ?person=). */
export const ALL_PEOPLE = "all";

/** Người lọc được trong tuần của sản phẩm: người làm / có khối lịch + người tham gia sự kiện — sắp tên (vi). */
export function filterPeople(view: Pick<ProductWeekView, "people" | "tasks" | "blocks">): ProductWeekPerson[] {
  return collectPeople([...view.people, ...view.tasks.map((t) => t.assignee), ...view.blocks.flatMap((b) => b.attendees)]);
}

/** Khối là SỰ KIỆN của sản phẩm (không gắn việc trong danh sách) — hiện ở nhóm "Sự kiện". */
export const isEventBlock = (block: Pick<ProductWeekBlock, "task">) => block.task === null;

/** Người có mặt trong sự kiện: chủ lịch hoặc người tham gia. */
export const eventInvolves = (block: Pick<ProductWeekBlock, "userId" | "attendees">, person: string) =>
  block.userId === person || block.attendees.some((p) => p.id === person);

/**
 * View chỉ còn phần của 1 người (MỚI, không sửa đầu vào): việc người đó là PIC (khối lịch của các việc đó — kể cả người
 * khác làm hộ), sự kiện người đó là chủ / tham gia; tổng tuần tính lại trên phần còn lại. "all" → trả lại nguyên view.
 */
export function viewForPerson(view: ProductWeekView, person: string): ProductWeekView {
  if (person === ALL_PEOPLE) return view;
  const tasks = view.tasks.filter((t) => t.assignee?.id === person);
  const kept = new Set(tasks.map(taskRef));
  const blocks = view.blocks.filter((b) => (b.task ? kept.has(taskRef(b.task)) : eventInvolves(b, person)));
  return {
    ...view,
    people: view.people.filter((p) => p.id === person),
    tasks,
    blocks,
    summary: summarizeProductWeek(tasks, blocks),
  };
}

// ---------- Sự kiện của sản phẩm (owner 2026-10-28: sự kiện / cuộc họp gắn sản phẩm cũng hiện ở tab) ----------

export interface EventLine {
  /** "<chủ lịch>|<tên chuẩn hoá>" — cùng người + cùng tên (vd họp daily cả tuần) = 1 dòng. */
  key: string;
  title: string;
  owner: ProductWeekPerson | null;
  /** Người tham gia (gộp các buổi, bỏ chủ lịch), theo thứ tự xuất hiện. */
  attendees: ProductWeekPerson[];
  cells: { day: Ymd; blocks: ProductWeekBlock[] }[];
  minutes: number;
}

const eventKey = (block: Pick<ProductWeekBlock, "userId" | "title">) => `${block.userId}|${block.title.trim().toLocaleLowerCase("vi")}`;

/** Dòng "Sự kiện": khối không gắn việc, gộp theo chủ lịch + tên; sắp theo buổi đầu tiên (ngày, giờ) rồi tên. */
export function buildEventLines(view: Pick<ProductWeekView, "people" | "blocks" | "days">): EventLine[] {
  const peopleById = new Map(view.people.map((p) => [p.id, p]));
  const sorted = view.blocks
    .filter(isEventBlock)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.startMin - b.startMin || a.endMin - b.endMin || (a.id < b.id ? -1 : 1)));
  const groups = new Map<string, ProductWeekBlock[]>();
  for (const block of sorted) groups.set(eventKey(block), [...(groups.get(eventKey(block)) ?? []), block]);
  return [...groups.entries()].map(([key, blocks]) => {
    const first = blocks[0];
    const attendees = collectAttendees(blocks, first.userId);
    return {
      key,
      title: first.title,
      owner: peopleById.get(first.userId) ?? null,
      attendees,
      cells: view.days.map((day) => ({ day, blocks: blocks.filter((b) => b.day === day) })),
      minutes: blocks.reduce((sum, b) => sum + Math.max(0, b.endMin - b.startMin), 0),
    };
  });
}

function collectAttendees(blocks: readonly ProductWeekBlock[], ownerId: string): ProductWeekPerson[] {
  const seen = new Map<string, ProductWeekPerson>();
  for (const person of blocks.flatMap((b) => b.attendees)) {
    if (person.id !== ownerId && !seen.has(person.id)) seen.set(person.id, person);
  }
  return [...seen.values()];
}

/** "09:30–10:30 · Họp sprint · Lan + 2 người" — tooltip / trình đọc màn hình của chip sự kiện. */
export function eventChipDescription(tr: Translate, block: ProductWeekBlock, owner: ProductWeekPerson | null): string {
  const who = owner ? ` · ${owner.name}${block.attendees.length ? tr("nguoi", { length: block.attendees.length }) : ""}` : "";
  return tr("bamDeXemSuKien", { value: compactRange(block.startMin, block.endMin), title: block.title, who });
}

// ---------- Tạo khối từ ô ngày (QMSDEV-46) ----------

/** Giờ điền sẵn khi tạo khối từ ô ngày: bắt đầu 09:00, dài = ước lượng (làm tròn lên 15'), không có → 1 giờ; tối đa 24:00. */
export const CREATE_START_MIN = 540;
export function createRangeForEstimate(estimateMinutes: number | null): { startMin: number; endMin: number } {
  const duration = estimateMinutes && estimateMinutes > 0 ? Math.ceil(estimateMinutes / 15) * 15 : 60;
  return { startMin: CREATE_START_MIN, endMin: Math.min(CREATE_START_MIN + duration, 1440) };
}

interface CreateContext {
  me: { id: string };
  viewable: readonly { id: string; canManage: boolean }[];
}

/** Người xếp lịch được cho (canManage) — danh sách cho ô "Lịch của". */
export const manageablePeople = <T extends { canManage: boolean }>(viewable: readonly T[]): T[] => viewable.filter((v) => v.canManage);

/** Lịch của ai mặc định: PIC nếu người bấm xếp lịch hộ được; không (hoặc chưa giao) → người bấm. */
export function createOwnerId(task: Pick<ProductWeekTask, "assignee">, ctx: CreateContext): string {
  const pic = task.assignee?.id;
  return pic && ctx.viewable.some((v) => v.id === pic && v.canManage) ? pic : ctx.me.id;
}

/** Giá trị form "Tạo sự kiện" khi bấm ô ngày `day` của dòng việc `task`. */
export function createValuesForTask(task: ProductWeekTask, day: Ymd, ctx: CreateContext) {
  return {
    title: task.title,
    notes: "",
    day,
    ...createRangeForEstimate(task.estimateMinutes),
    ownerId: createOwnerId(task, ctx),
    attendees: [] as { id: string; name: string }[],
    task: { id: task.id, key: task.key, title: task.title, type: task.type, kind: task.kind, parent: task.kind === "subtask" ? task.parent : null },
    color: null,
    productId: null,
  };
}
