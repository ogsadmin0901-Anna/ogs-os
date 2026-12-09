import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, weekDays, weekRange, type Ymd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { hoursToMinutes } from "@/lib/calendar-task-metrics";
import { getSpaceMembership } from "@/lib/authz";
import { decideOwnedAccess, isOwnedBy } from "@/lib/space-decision";
import { calendarItemWhere, visibleWorkItemWhere, type CalendarAccess } from "@/lib/time-block-access";
import { OPEN, dateOnly, itemKey, parentWhere, subtaskKey } from "@/lib/time-block-queries";
import { findChecklistCounts, findTaskMinutes, NO_MINUTES } from "@/lib/time-block-task-minutes";
import { findDailySpent, type DailySpent } from "@/lib/work-week/minutes";
import { loadSnapshots, type SnapshotRow } from "@/lib/work-week/snapshot";
import { weekSprintWhere } from "@/lib/work-week/sprint-scope";
import {
  buildHistory,
  weekStartPercent,
  compareWeekTasks,
  positiveWeight,
  resolveProgress,
  subtaskPercent,
  snapshotKey,
  summarizeWeek,
  weekReasons,
  type SummaryTask,
} from "@/lib/work-week/progress";
import type { WeekChecklistItem, WeekTask, WorkWeekView } from "@/lib/work-week/types";

// Công việc tuần của 1 người (Calendar → Tuần làm việc, docs/calendar/WORK-WEEK.md §Cách tính). Server-only, gọi SAU
// requireCalendarAccess + resolveCalendarPerson. Việc: work item (không Epic / Deal) + subtask mà người đó là PIC (chỉ
// assignee, không tính người tạo). Chế độ "sprint" (mặc định — tab Công việc tuần, Toàn đội): việc (subtask: việc cha)
// THUỘC SPRINT của tuần (weekSprintWhere) và chưa xong / có khối lịch / hạn chót / xong trong tuần. Chế độ "all": mọi việc
// có khối thời gian (trên lịch người đó) trong tuần, hạn chót trong tuần, thuộc sprint đang chạy (chưa xong), hoặc xong
// trong tuần. Chỉ space người XEM đọc được (calendarItemWhere / parentWhere, security level). Không N+1: mỗi bước 1 truy
// vấn cho cả lô.

/**
 * "sprint": chỉ việc thuộc sprint của tuần (owner 2026-11-03) — tab Công việc tuần, Toàn đội.
 * "all": thêm việc ngoài sprint có lịch / hạn / xong trong tuần — ô chọn việc của sự kiện, cảnh báo "Chưa xếp lịch" trên
 * Lịch, chụp tiến độ khi nộp báo cáo.
 */
export type WeekTaskScope = "sprint" | "all";

/** Trần số việc mỗi loại (work item / subtask) trong 1 tuần. */
const TASK_CAP = 300;
/** Trần số mục checklist trả về mỗi việc (đếm done / total vẫn đủ — findChecklistCounts). */
const CHECKLIST_CAP = 100;
const SIGNAL_CAP = 3000;
const DEAL_TYPE_NAME = "Deal";

const NOT_EPIC_OR_DEAL: Prisma.WorkItemWhereInput = {
  OR: [{ typeId: null }, { workItemType: { name: { notIn: [EPIC_TYPE_NAME, DEAL_TYPE_NAME] } } }],
};

const SPACE_REF = { select: { key: true, name: true } } as const;
const SPRINT_REF = { select: { status: true } } as const;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  deadline: true,
  progress: true,
  updatedAt: true,
  atRisk: true,
  riskNote: true,
  workItemType: { select: { name: true } },
  spaceId: true,
  assigneeId: true,
  reporterId: true,
  ownerId: true,
  space: SPACE_REF,
  sprint: SPRINT_REF,
  subtasks: {
    select: { id: true, title: true, status: true, progress: true, estimate: true, assigneeId: true, reporterId: true, updatedAt: true },
    orderBy: [{ order: "asc" }, { id: "asc" }],
    take: CHECKLIST_CAP,
  },
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  estimate: true,
  deadline: true,
  progress: true,
  assigneeId: true,
  reporterId: true,
  updatedAt: true,
  workItem: {
    select: {
      id: true,
      title: true,
      taskNumber: true, taskCode: true,
      spaceId: true,
      assigneeId: true,
      reporterId: true,
      ownerId: true,
      space: SPACE_REF,
      sprint: SPRINT_REF,
    },
  },
} satisfies Prisma.SubtaskSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;

interface WeekWindow {
  weekStart: Ymd;
  weekEnd: Ymd;
  /** Tuần đã bắt đầu (T2 ≤ hôm nay). */
  started: boolean;
  /** [T2 00:00, T2 tuần sau 00:00) giờ VN. */
  range: { from: Date; to: Date };
  /** Cột @db.Date: [T2, T2 tuần sau). */
  dayFrom: Date;
  dayTo: Date;
}

function weekWindow(weekStart: Ymd, today: Ymd): WeekWindow {
  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    started: weekStart <= today,
    range: weekRange(weekStart),
    dayFrom: vnDateFromYMD(weekStart),
    dayTo: vnDateFromYMD(addDays(weekStart, 7)),
  };
}

/** Khối thời gian trên lịch người đó trong tuần (việc / subtask đã xếp) + việc chuyển sang DONE trong tuần. */
async function weekSignals(personId: string, week: WeekWindow) {
  const [blocks, doneRows] = await Promise.all([
    db.timeBlock.findMany({
      where: {
        userId: personId,
        startAt: { gte: week.range.from, lt: week.range.to },
        OR: [{ workItemId: { not: null } }, { subtaskId: { not: null } }],
      },
      select: { workItemId: true, subtaskId: true },
      take: SIGNAL_CAP,
    }),
    db.taskActivity.findMany({
      where: { field: "status", newValue: "DONE", createdAt: { gte: week.range.from, lt: week.range.to }, workItem: { assigneeId: personId } },
      select: { workItemId: true },
      distinct: ["workItemId"],
      take: SIGNAL_CAP,
    }),
  ]);
  return {
    scheduledItems: new Set(blocks.flatMap((block) => (block.workItemId ? [block.workItemId] : []))),
    scheduledSubtasks: new Set(blocks.flatMap((block) => (block.subtaskId ? [block.subtaskId] : []))),
    doneItems: new Set(doneRows.map((row) => row.workItemId)),
  };
}

type Signals = Awaited<ReturnType<typeof weekSignals>>;

function findItems(access: CalendarAccess, personId: string, week: WeekWindow, signals: Signals, scope: WeekTaskScope) {
  const sprintScoped = scope === "sprint";
  return db.workItem.findMany({
    where: {
      assigneeId: personId,
      AND: [
        calendarItemWhere(access),
        NOT_EPIC_OR_DEAL,
        IN_DELIVERY,
        visibleWorkWhere(),
        visibleWorkItemWhere(access.actorId),
        ...(sprintScoped ? [weekSprintWhere(week.dayFrom, week.dayTo, week.started)] : []),
        {
          OR: [
            { id: { in: [...signals.scheduledItems] } },
            { deadline: { gte: week.dayFrom, lt: week.dayTo } },
            sprintScoped ? { status: OPEN } : { status: OPEN, sprint: { status: "ACTIVE" } },
            { id: { in: [...signals.doneItems] } },
          ],
        },
      ],
    },
    select: ITEM_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { backlogOrder: "asc" }, { id: "asc" }],
    take: TASK_CAP,
  });
}

/** Subtask: "xong trong tuần" ≈ DONE và sửa lần cuối trong tuần (subtask không có lịch sử trạng thái). */
function findSubtasks(access: CalendarAccess, personId: string, week: WeekWindow, signals: Signals, scope: WeekTaskScope) {
  const sprintScoped = scope === "sprint";
  return db.subtask.findMany({
    where: {
      assigneeId: personId,
      workItem: sprintScoped ? { AND: [parentWhere(access), weekSprintWhere(week.dayFrom, week.dayTo, week.started)] } : parentWhere(access),
      OR: [
        { id: { in: [...signals.scheduledSubtasks] } },
        { deadline: { gte: week.dayFrom, lt: week.dayTo } },
        sprintScoped ? { status: OPEN } : { status: OPEN, workItem: { sprint: { status: "ACTIVE" } } },
        { status: "DONE", updatedAt: { gte: week.range.from, lt: week.range.to } },
      ],
    },
    select: SUBTASK_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { order: "asc" }, { id: "asc" }],
    take: TASK_CAP,
  });
}

/** Lần chuyển sang DONE gần nhất của từng việc (1 truy vấn cho cả lô). */
async function findDoneAt(itemIds: readonly string[]): Promise<Map<string, Date>> {
  if (itemIds.length === 0) return new Map();
  const rows = await db.taskActivity.groupBy({
    by: ["workItemId"],
    where: { workItemId: { in: [...itemIds] }, field: "status", newValue: "DONE" },
    _max: { createdAt: true },
  });
  return new Map(rows.flatMap((row) => (row._max.createdAt ? [[row.workItemId, row._max.createdAt] as const] : [])));
}

type EditDecider = (spaceId: string | null, owners: readonly (string | null)[]) => boolean;

/** Quyền sửa việc (assertWorkItemAccess / assertSubtaskAccess "edit") cho cả lô: 1 lần nạp vai trò mỗi space. */
async function editDecider(access: CalendarAccess, spaceIds: readonly string[]): Promise<EditDecider> {
  if (access.isAdmin) return () => true;
  const ids = [...new Set(spaceIds)];
  const memberships = new Map(await Promise.all(ids.map(async (id) => [id, await getSpaceMembership(id, access.actorId)] as const)));
  return (spaceId, owners) => {
    if (!spaceId) return false;
    const actor = { userId: access.actorId, spaceId, isAdmin: false, membership: memberships.get(spaceId) ?? null };
    return decideOwnedAccess(actor, "edit", isOwnedBy(access.actorId, ...owners));
  };
}

export interface WeekTasksResult {
  tasks: WeekTask[];
  summary: WorkWeekView["summary"];
  /** Điểm "hôm nay" để ghi snapshot (khi xem tuần đang chạy). */
  snapshots: SnapshotRow[];
}

interface BuildContext {
  week: WeekWindow;
  /** Chế độ "sprint": mọi dòng đã thuộc sprint của tuần (lọc ở truy vấn). */
  sprintScoped: boolean;
  days: Ymd[];
  today: Ymd;
  signals: Signals;
  canEdit: EditDecider;
  minutes: Awaited<ReturnType<typeof findTaskMinutes>>;
  checklists: Awaited<ReturnType<typeof findChecklistCounts>>;
  daily: Map<string, DailySpent>;
  snapshots: Map<string, { date: Ymd; percent: number }[]>;
  /** Việc DONE → lần chuyển sang DONE gần nhất (lịch sử trạng thái). */
  doneAt: Map<string, Date>;
}

function historyOf(ctx: BuildContext, key: string, livePercent: number) {
  const spent = ctx.daily.get(key);
  return buildHistory({
    days: ctx.days,
    today: ctx.today,
    snapshots: ctx.snapshots.get(key) ?? [],
    livePercent,
    spentBeforeSeconds: spent?.beforeSeconds ?? 0,
    spentDaySeconds: spent?.days ?? new Map(),
  });
}

/** % lúc vào tuần (weekStartPercent): xong trước T2 → 100 · không sửa từ trước T2 → % hiện tại · còn lại → snapshot trước tuần. */
function startPercentOf(ctx: BuildContext, key: string, input: { status: string; progress: number; doneAt: Date | null; changedAt: Date }): number {
  const before = (ctx.snapshots.get(key) ?? []).filter((point) => point.date < ctx.week.weekStart);
  const last = before.length > 0 ? before.reduce((a, b) => (b.date > a.date ? b : a)) : null;
  return weekStartPercent({ ...input, snapshotPercent: last?.percent ?? null }, ctx.week.range.from);
}

/** Lần sửa cuối của việc, tính cả subtask (% theo checklist đổi khi subtask đổi). */
function itemChangedAt(row: ItemRow): Date {
  return row.subtasks.reduce((latest, sub) => (sub.updatedAt > latest ? sub.updatedAt : latest), row.updatedAt);
}

/** Trọng số % tuần của việc (QMSDEV-55): giờ của chính việc; trống → cộng giờ các subtask (subtask trống = 0). */
function itemWeightMinutes(row: ItemRow): number {
  const own = positiveWeight(row.estimate);
  if (own > 0) return hoursToMinutes(own) ?? 0;
  return hoursToMinutes(row.subtasks.reduce((sum, sub) => sum + positiveWeight(sub.estimate), 0)) ?? 0;
}

function toItemTask(row: ItemRow, ctx: BuildContext): WeekTask {
  const minutes = ctx.minutes.items.get(row.id) ?? NO_MINUTES;
  const count = ctx.checklists.get(row.id);
  const percents = row.subtasks.map((sub) => subtaskPercent(sub.status, sub.progress));
  const checklist = count && count.total > 0 ? count : null;
  // % theo checklist = trung bình % các subtask (đủ danh sách thì dùng; bị cắt CHECKLIST_CAP → done ÷ total).
  const fullList = checklist !== null && percents.length === checklist.total;
  const { progress, source } = resolveProgress({ checklist: checklist && fullList ? { ...checklist, percents, weights: row.subtasks.map((sub) => sub.estimate) } : checklist, manual: row.progress, status: row.status });
  const canEdit = ctx.canEdit(row.spaceId, [row.reporterId, row.assigneeId, row.ownerId]);
  const checklistItems: WeekChecklistItem[] = row.subtasks.map((sub) => ({
    id: sub.id,
    title: sub.title,
    done: sub.status === "DONE",
    progress: subtaskPercent(sub.status, sub.progress),
    canEdit: canEdit || ctx.canEdit(row.spaceId, [sub.reporterId, sub.assigneeId]),
  }));
  const deadline = row.deadline ? dateOnly(row.deadline) : null;
  return {
    kind: "item",
    id: row.id,
    key: itemKey(row) ?? "",
    title: row.title,
    spaceId: row.spaceId ?? "",
    spaceName: row.space?.name ?? "",
    parent: null,
    status: row.status,
    deadline,
    estimateMinutes: hoursToMinutes(row.estimate),
    weightMinutes: itemWeightMinutes(row),
    spentMinutes: minutes.spentMinutes,
    upcomingMinutes: minutes.upcomingMinutes,
    checklist,
    checklistItems,
    progress,
    progressSource: source,
    manualProgress: row.progress,
    history: historyOf(ctx, snapshotKey("item", row.id), progress),
    startPercent: startPercentOf(ctx, snapshotKey("item", row.id), {
      status: row.status,
      progress,
      doneAt: ctx.doneAt.get(row.id) ?? null,
      changedAt: itemChangedAt(row),
    }),
    canEdit,
    atRisk: row.atRisk,
    riskNote: row.riskNote,
    typeName: row.workItemType?.name ?? null,
    reasons: weekReasons(
      {
        scheduled: ctx.signals.scheduledItems.has(row.id),
        deadline,
        inSprint: ctx.sprintScoped || row.sprint?.status === "ACTIVE",
        status: row.status,
        doneInWeek: ctx.signals.doneItems.has(row.id),
      },
      ctx.week.weekStart,
      ctx.week.weekEnd,
    ),
  };
}

function toSubtaskTask(row: SubtaskRow, ctx: BuildContext, doneInWeek: boolean): WeekTask {
  const parent = row.workItem;
  const minutes = ctx.minutes.subtasks.get(row.id) ?? NO_MINUTES;
  const { progress, source } = resolveProgress({ checklist: null, manual: row.progress, status: row.status });
  const parentKey = itemKey(parent) ?? "";
  const canEdit =
    ctx.canEdit(parent.spaceId, [parent.reporterId, parent.assigneeId, parent.ownerId]) ||
    ctx.canEdit(parent.spaceId, [row.reporterId, row.assigneeId]);
  const deadline = row.deadline ? dateOnly(row.deadline) : null;
  return {
    kind: "subtask",
    id: row.id,
    key: subtaskKey(row) ?? parentKey,
    title: row.title,
    spaceId: parent.spaceId ?? "",
    spaceName: parent.space?.name ?? "",
    parent: { id: parent.id, key: parentKey, title: parent.title },
    status: row.status,
    deadline,
    estimateMinutes: hoursToMinutes(row.estimate),
    weightMinutes: hoursToMinutes(positiveWeight(row.estimate)) ?? 0,
    spentMinutes: minutes.spentMinutes,
    upcomingMinutes: minutes.upcomingMinutes,
    checklist: null,
    checklistItems: [],
    progress,
    progressSource: source,
    manualProgress: row.progress,
    history: historyOf(ctx, snapshotKey("subtask", row.id), progress),
    startPercent: startPercentOf(ctx, snapshotKey("subtask", row.id), { status: row.status, progress, doneAt: null, changedAt: row.updatedAt }),
    canEdit,
    reasons: weekReasons(
      {
        scheduled: ctx.signals.scheduledSubtasks.has(row.id),
        deadline,
        inSprint: ctx.sprintScoped || parent.sprint?.status === "ACTIVE",
        status: row.status,
        doneInWeek,
      },
      ctx.week.weekStart,
      ctx.week.weekEnd,
    ),
  };
}

/** Phút đã làm tính vào tổng tuần: việc cha có subtask trong danh sách → chỉ khối gắn thẳng việc cha (không cộng 2 lần). */
function summaryRows(tasks: readonly WeekTask[], ctx: BuildContext): SummaryTask[] {
  const parentsWithSubtasks = new Set(tasks.flatMap((task) => (task.parent ? [task.parent.id] : [])));
  return tasks.map((task) => {
    let spent = task.spentMinutes;
    if (task.kind === "item" && parentsWithSubtasks.has(task.id)) {
      spent = Math.max(0, spent - (ctx.minutes.itemSubtasks.get(task.id)?.spentMinutes ?? 0));
    }
    return { status: task.status, progress: task.progress, estimateMinutes: task.estimateMinutes, summarySpentMinutes: spent };
  });
}

/** Công việc tuần của `personId` (người xem = access.actorId) tại `now`. */
export async function loadWeekTasks(
  access: CalendarAccess,
  personId: string,
  weekStart: Ymd,
  today: Ymd,
  now: Date,
  scope: WeekTaskScope = "sprint",
): Promise<WeekTasksResult> {
  const week = weekWindow(weekStart, today);
  const signals = await weekSignals(personId, week);
  const [items, subtasks] = await Promise.all([
    findItems(access, personId, week, signals, scope),
    findSubtasks(access, personId, week, signals, scope),
  ]);
  const itemIds = items.map((row) => row.id);
  const subtaskIds = subtasks.map((row) => row.id);
  const keys = [...itemIds.map((id) => snapshotKey("item", id)), ...subtaskIds.map((id) => snapshotKey("subtask", id))];
  const spaceIds = [...items.map((row) => row.spaceId), ...subtasks.map((row) => row.workItem.spaceId)].filter(
    (id): id is string => id !== null,
  );
  const doneIds = items.filter((row) => row.status === "DONE").map((row) => row.id);
  const [canEdit, minutes, checklists, daily, snapshots, doneAt] = await Promise.all([
    editDecider(access, spaceIds),
    findTaskMinutes(access, { itemIds, subtaskIds }, now),
    findChecklistCounts(itemIds),
    findDailySpent(access.actorId, { itemIds, subtaskIds }, week.range, now),
    loadSnapshots(keys, weekStart, week.weekEnd),
    findDoneAt(doneIds),
  ]);
  const ctx: BuildContext = {
    week,
    sprintScoped: scope === "sprint",
    days: weekDays(weekStart),
    today,
    signals,
    canEdit,
    minutes,
    checklists,
    daily,
    snapshots,
    doneAt,
  };
  const inWeek = (at: Date) => at >= week.range.from && at < week.range.to;
  const tasks = [
    ...items.map((row) => toItemTask(row, ctx)),
    ...subtasks.map((row) => toSubtaskTask(row, ctx, row.status === "DONE" && inWeek(row.updatedAt))),
  ]
    .filter((task) => task.reasons.length > 0)
    .sort(compareWeekTasks);
  return {
    tasks,
    summary: summarizeWeek(summaryRows(tasks, ctx)),
    snapshots: tasks.map((task) => ({
      itemKey: snapshotKey(task.kind, task.id),
      percent: task.progress,
      spentMinutes: task.spentMinutes,
    })),
  };
}
