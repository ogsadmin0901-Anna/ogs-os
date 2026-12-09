import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { monthDays } from "@/lib/calendar-periods";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { hoursToMinutes } from "@/lib/calendar-task-metrics";
import { findTaskMinutes } from "@/lib/time-block-task-minutes";
import { canManageUser, canWriteOwn, calendarItemWhere, visibleWorkItemWhere, type CalendarAccess } from "@/lib/time-block-access";
import { NOT_EPIC, SPACE_KEY, dateOnly, findRangeBlocks, itemKey, parentWhere, shapeBlocks, subtaskKey, type BlockRow } from "@/lib/time-block-queries";
import type { TimeBlockItem } from "@/lib/time-block-types";
import { snapshotKey, taskPercent } from "@/lib/work-week/progress";
import { loadPreviousPercents } from "@/lib/work-week/snapshot";
import { buildAllocation, classifyBlock, taskLinkedMinutes, type InsightBlock } from "@/lib/time-insight/allocation";
import { buildEfficiency, type EfficiencyTask } from "@/lib/time-insight/efficiency";
import { buildFreeTime, type FreeTime } from "@/lib/time-insight/free-time";
import { buildDailyLoad, trackingStart } from "@/lib/time-insight/daily-load";
import { monthRange, monthWeeks, splitByDay } from "@/lib/time-insight/month";
import { DEFAULT_WORK_HOURS } from "@/lib/time-insight/work-hours";
import type { TimeInsightView } from "@/lib/time-insight/types";

// Calendar → tab "Phân bổ thời gian" (src/lib/time-insight/types.ts). Server-only, gọi SAU requireCalendarAccess +
// resolveCalendarPerson (đã kiểm người xem được lịch của `personId`).
// Khối = mọi sự kiện trên lịch của người đó trong tháng (của họ + được mời) — đọc + ẩn đúng như lưới Lịch
// (findRangeBlocks + shapeBlocks): việc người xem không được thấy → "Bận", không lộ tên / việc / sản phẩm.
// Việc để đo hiệu quả: việc / subtask gắn khối của CHÍNH người đó trong tháng + việc / subtask giao cho người đó có hạn
// trong tháng — chỉ việc người xem thấy được trên Calendar (space truy cập được, không CRM, đã quyết định làm, security
// level). Không N+1: khối 1 truy vấn (+ lọc quyền theo lô), việc 2, lịch sử Xong 1, snapshot 1–2, phút đã xếp 1.

/** Trần số việc / subtask mỗi loại trong 1 tháng của 1 người. */
const TASK_CAP = 400;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  deadline: true,
  progress: true,
  createdAt: true,
  updatedAt: true,
  assigneeId: true,
  space: SPACE_KEY,
  subtasks: { select: { status: true, progress: true, estimate: true } },
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  estimate: true,
  deadline: true,
  progress: true,
  createdAt: true,
  updatedAt: true,
  assigneeId: true,
  workItem: { select: { id: true, title: true, taskNumber: true, taskCode: true, space: SPACE_KEY } },
} satisfies Prisma.SubtaskSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;

interface MonthWindow {
  month: string;
  from: Date;
  to: Date;
  firstDay: Ymd;
  lastDay: Ymd;
  nextFirstDay: Ymd;
}

// ==================== Khối ====================

/** Khối gắn việc mà người xem không thấy nội dung (shapeBlocks đã đổi thành "Bận"). */
const isHidden = (row: BlockRow, shaped: TimeBlockItem) => (row.workItemId !== null || row.subtaskId !== null) && !shaped.workItem && !shaped.subtask;

function toInsightBlock(row: BlockRow, shaped: TimeBlockItem, window: MonthWindow): InsightBlock {
  const hidden = isHidden(row, shaped);
  const subtask = hidden ? null : (shaped.subtask ?? null);
  const item = hidden ? null : shaped.workItem;
  const kind = classifyBlock({ hidden, subtask: !!subtask, workItemType: item?.type?.name, linked: !!item, attendeeCount: row.attendees.length });
  const task = subtask
    ? { kind: "subtask" as const, id: subtask.id, key: subtask.key, title: subtask.title, status: subtask.status, progress: subtask.progress ?? 0 }
    : item
      ? { kind: "item" as const, id: item.id, key: item.key, title: item.title, status: item.status, progress: item.progress ?? 0 }
      : null;
  return {
    id: row.id,
    ownerId: row.userId,
    pieces: splitByDay(row.startAt, row.endAt, window),
    kind,
    task,
    product: hidden ? null : (shaped.product ?? null),
  };
}

// ==================== Việc ====================

interface ScheduledIds {
  items: string[];
  subtasks: string[];
}

/** Việc / subtask gắn khối của chính người đó (khối xem được) trong tháng. */
function scheduledIds(blocks: readonly InsightBlock[], personId: string): ScheduledIds {
  const own = blocks.filter((b) => b.ownerId === personId && b.task && b.pieces.length > 0);
  return {
    items: [...new Set(own.flatMap((b) => (b.task?.kind === "item" ? [b.task.id] : [])))],
    subtasks: [...new Set(own.flatMap((b) => (b.task?.kind === "subtask" ? [b.task.id] : [])))],
  };
}

function findItems(access: CalendarAccess, personId: string, ids: ScheduledIds, window: MonthWindow): Promise<ItemRow[]> {
  return db.workItem.findMany({
    where: {
      AND: [
        calendarItemWhere(access),
        IN_DELIVERY,
        visibleWorkWhere(),
        NOT_EPIC,
        visibleWorkItemWhere(access.actorId),
        {
          OR: [
            ...(ids.items.length ? [{ id: { in: ids.items } }] : []),
            { assigneeId: personId, deadline: { gte: vnDateFromYMD(window.firstDay), lt: vnDateFromYMD(window.nextFirstDay) } },
          ],
        },
      ],
    },
    select: ITEM_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: TASK_CAP,
  });
}

function findSubtasks(access: CalendarAccess, personId: string, ids: ScheduledIds, window: MonthWindow): Promise<SubtaskRow[]> {
  return db.subtask.findMany({
    where: {
      workItem: parentWhere(access),
      OR: [
        ...(ids.subtasks.length ? [{ id: { in: ids.subtasks } }] : []),
        { assigneeId: personId, deadline: { gte: vnDateFromYMD(window.firstDay), lt: vnDateFromYMD(window.nextFirstDay) } },
      ],
    },
    select: SUBTASK_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: TASK_CAP,
  });
}

/** Lần chuyển Xong gần nhất (trước hết tháng) của các work item — 1 truy vấn. */
async function lastDoneAt(itemIds: readonly string[], before: Date): Promise<Map<string, Date>> {
  if (itemIds.length === 0) return new Map();
  const rows = await db.taskActivity.findMany({
    where: { workItemId: { in: [...itemIds] }, field: "status", newValue: "DONE", createdAt: { lt: before } },
    select: { workItemId: true, createdAt: true },
    orderBy: [{ workItemId: "asc" }, { createdAt: "desc" }],
    distinct: ["workItemId"],
  });
  return new Map(rows.map((row) => [row.workItemId, row.createdAt]));
}

interface TaskFacts {
  startPercents: Map<string, number>;
  /** null = tháng đang chạy / tương lai → % cuối = % hiện tại. */
  endPercents: Map<string, number> | null;
  doneAt: Map<string, Date>;
  minutes: Awaited<ReturnType<typeof findTaskMinutes>>;
}

function doneFlags(status: string, doneAt: Date | undefined, window: MonthWindow) {
  if (status !== "DONE" || !doneAt) return { doneInMonth: false, doneBeforeMonth: false };
  return { doneInMonth: doneAt >= window.from && doneAt < window.to, doneBeforeMonth: doneAt < window.from };
}

/** % đầu / cuối tháng: snapshot gần nhất trước mốc; việc tạo trong tháng bắt đầu từ 0%. */
function percents(key: string, createdAt: Date, live: number, doneInMonth: boolean, facts: TaskFacts, window: MonthWindow) {
  const start = facts.startPercents.get(key) ?? (createdAt >= window.from ? 0 : null);
  const end = facts.endPercents === null ? live : (facts.endPercents.get(key) ?? (doneInMonth ? 100 : null));
  return { startPercent: start, endPercent: end };
}

function itemTask(row: ItemRow, personId: string, scheduled: Set<string>, facts: TaskFacts, window: MonthWindow): EfficiencyTask {
  const progress = taskPercent({ status: row.status, manual: row.progress, subtasks: row.subtasks });
  // Không có lịch sử trạng thái (dữ liệu cũ) → lấy lần sửa cuối làm mốc Xong.
  const flags = doneFlags(row.status, facts.doneAt.get(row.id) ?? row.updatedAt, window);
  const minutes = facts.minutes.items.get(row.id);
  return {
    kind: "item",
    id: row.id,
    key: itemKey(row),
    title: row.title,
    parent: null,
    status: row.status,
    progress,
    scheduled: scheduled.has(row.id),
    assigned: row.assigneeId === personId,
    deadline: row.deadline ? dateOnly(row.deadline) : null,
    ...flags,
    ...percents(snapshotKey("item", row.id), row.createdAt, progress, flags.doneInMonth, facts, window),
    estimateMinutes: hoursToMinutes(row.estimate),
    scheduledTotalMinutes: minutes ? minutes.spentMinutes + minutes.upcomingMinutes : 0,
  };
}

function subtaskTask(row: SubtaskRow, personId: string, scheduled: Set<string>, facts: TaskFacts, window: MonthWindow): EfficiencyTask {
  const progress = taskPercent({ status: row.status, manual: row.progress });
  // Subtask không có lịch sử trạng thái → "Xong lúc" ≈ lần sửa cuối (như Công việc tuần).
  const flags = doneFlags(row.status, row.updatedAt, window);
  const minutes = facts.minutes.subtasks.get(row.id);
  return {
    kind: "subtask",
    id: row.id,
    key: subtaskKey(row) ?? itemKey(row.workItem),
    title: row.title,
    parent: { id: row.workItem.id, key: itemKey(row.workItem) ?? "", title: row.workItem.title },
    status: row.status,
    progress,
    scheduled: scheduled.has(row.id),
    assigned: row.assigneeId === personId,
    deadline: row.deadline ? dateOnly(row.deadline) : null,
    ...flags,
    ...percents(snapshotKey("subtask", row.id), row.createdAt, progress, flags.doneInMonth, facts, window),
    estimateMinutes: hoursToMinutes(row.estimate),
    scheduledTotalMinutes: minutes ? minutes.spentMinutes + minutes.upcomingMinutes : 0,
  };
}

async function loadEfficiencyTasks(
  access: CalendarAccess,
  personId: string,
  blocks: readonly InsightBlock[],
  window: MonthWindow,
  today: Ymd,
  now: Date,
): Promise<EfficiencyTask[]> {
  const ids = scheduledIds(blocks, personId);
  const [items, subtasks] = await Promise.all([findItems(access, personId, ids, window), findSubtasks(access, personId, ids, window)]);
  if (items.length === 0 && subtasks.length === 0) return [];
  const keys = [...items.map((r) => snapshotKey("item", r.id)), ...subtasks.map((r) => snapshotKey("subtask", r.id))];
  const monthOver = window.lastDay < today;
  const [startPercents, endPercents, doneAt, minutes] = await Promise.all([
    loadPreviousPercents(keys, window.firstDay),
    monthOver ? loadPreviousPercents(keys, window.nextFirstDay) : Promise.resolve(null),
    lastDoneAt(items.filter((r) => r.status === "DONE").map((r) => r.id), window.to),
    findTaskMinutes(access, { itemIds: items.map((r) => r.id), subtaskIds: subtasks.map((r) => r.id) }, now),
  ]);
  const facts: TaskFacts = { startPercents, endPercents, doneAt, minutes };
  const scheduledItems = new Set(ids.items);
  const scheduledSubtasks = new Set(ids.subtasks);
  return [
    ...items.map((row) => itemTask(row, personId, scheduledItems, facts, window)),
    ...subtasks.map((row) => subtaskTask(row, personId, scheduledSubtasks, facts, window)),
  ];
}

/**
 * Giờ làm để đánh giá, chỉ từ ngày bắt đầu dùng lịch `fromDay` (null = chưa dùng → 0): đã qua (các ngày trước hôm nay)
 * + phần có sự kiện + tổng cả tháng.
 */
function elapsedOf(free: FreeTime, fromDay: Ymd | null): { capacity: number; busy: number; total: number } {
  const tracked = fromDay === null ? [] : free.days.filter((d) => d.day >= fromDay);
  const past = tracked.filter((d) => d.past);
  return {
    capacity: past.reduce((s, d) => s + d.capacityMinutes, 0),
    busy: past.reduce((s, d) => s + d.busyMinutes, 0),
    total: tracked.reduce((s, d) => s + d.capacityMinutes, 0),
  };
}

/** Ngày (giờ VN) có sự kiện đầu tiên trên lịch của người đó (của họ hoặc được mời) — null nếu chưa có. */
async function firstEventDay(personId: string): Promise<Ymd | null> {
  const first = await db.timeBlock.findFirst({
    where: { OR: [{ userId: personId }, { attendees: { some: { userId: personId } } }] },
    orderBy: { startAt: "asc" },
    select: { startAt: true },
  });
  return first ? vnYmd(first.startAt) : null;
}

/** Tháng `month` ("YYYY-MM") trên lịch của `personId` (đã kiểm quyền xem) — người xem = access.actorId. */
export async function loadTimeInsight(access: CalendarAccess, personId: string, month: string, now: Date = new Date()): Promise<TimeInsightView> {
  const today = vnYmd(now);
  const range = monthRange(month);
  const window: MonthWindow = { month, ...range };
  const weeks = monthWeeks(month);
  const [person, rows, firstDay] = await Promise.all([
    db.user.findUnique({ where: { id: personId }, select: { id: true, name: true, avatarUrl: true } }),
    findRangeBlocks(personId, range.firstDay, range.nextFirstDay),
    firstEventDay(personId),
  ]);
  const shaped = await shapeBlocks(rows, access);
  const blocks = rows.map((row, i) => toInsightBlock(row, shaped[i], window)).filter((b) => b.pieces.length > 0);
  const workHours = DEFAULT_WORK_HOURS;
  const nowMinute = vnMinuteOfDay(now);
  const allocation = buildAllocation(blocks, weeks);
  const fromDay = trackingStart(firstDay);
  const free = buildFreeTime({ days: monthDays(month), weeks, busy: blocks.flatMap((b) => b.pieces), hours: workHours, today, nowMinute, trackedFrom: fromDay });
  const tasks = await loadEfficiencyTasks(access, personId, blocks, window, today, now);
  const elapsed = elapsedOf(free, fromDay);
  const efficiency = buildEfficiency(
    {
      tasks,
      today,
      minutes: { task: taskLinkedMinutes(allocation.byKind), event: allocation.byKind.event, busy: allocation.byKind.busy },
      elapsedCapacityMinutes: elapsed.capacity,
      elapsedBusyMinutes: elapsed.busy,
      totalCapacityMinutes: elapsed.total,
      daily: buildDailyLoad(free.days, fromDay, workHours),
    },
    { from: range.firstDay, to: range.lastDay },
  );
  return {
    person: person ?? { id: personId, name: "Người dùng", avatarUrl: null },
    month,
    today,
    nowMinute,
    weeks,
    canSchedule: personId === access.actorId ? canWriteOwn(access, null) : canManageUser(access, personId),
    workHours,
    allocation,
    efficiency,
    free,
  };
}
