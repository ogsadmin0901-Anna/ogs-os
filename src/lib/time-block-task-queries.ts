import { Prisma, type Priority } from "@prisma/client";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import { db } from "@/lib/db";
import { calendarTaskWhere, visibleWorkItemIds, visibleWorkItemWhere, type CalendarAccess } from "@/lib/time-block-access";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import {
  ITEM_TYPE,
  NOT_EPIC,
  OPEN,
  PARENT_SELECT,
  PERSON,
  SPACE_KEY,
  dateOnly,
  itemKey,
  subtaskKey,
  taskParentWhere,
  toParent,
} from "@/lib/time-block-queries";
import { findChecklistCounts, findTaskMinutes, NO_MINUTES, type TaskMinutes } from "@/lib/time-block-task-minutes";
import type { CalendarChecklistCount, CalendarMinutes, CalendarTask } from "@/lib/time-block-types";

// Việc để xếp lịch (panel "Việc cần làm" + ô chọn việc của form khối thời gian) — SUBTASK ưu tiên, kèm số liệu
// thời gian (đã làm / sắp tới — src/lib/time-block-task-minutes.ts) + checklist (subtask) của work item.
// File THƯỜNG — chỉ server action gọi, SAU requireCalendarAccess. Lọc theo security level của người xem.

/** Số việc / subtask lấy về để xếp hạng (hạn chót → độ ưu tiên → thứ tự backlog) trước khi cắt `limit`. */
const TASK_CANDIDATE_CAP = 1000;

const INT4_MAX = 2_147_483_647;
const PRIORITY_RANK: Record<Priority, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const ITEM_CANDIDATE_SELECT = {
  id: true,
  deadline: true,
  priority: true,
  backlogOrder: true,
  securityLevelId: true,
} satisfies Prisma.WorkItemSelect;

const SUBTASK_CANDIDATE_SELECT = {
  id: true,
  deadline: true,
  priority: true,
  order: true,
  workItem: { select: { id: true, backlogOrder: true, securityLevelId: true } },
} satisfies Prisma.SubtaskSelect;

const TASK_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  deadline: true,
  deadlineAt: true,
  space: SPACE_KEY,
  workItemType: ITEM_TYPE,
  assignee: PERSON,
  // Cờ rủi ro + mô tả (EXC-1786) — icon cạnh tên việc ở panel "Việc cần làm".
  atRisk: true,
  riskNote: true,
} satisfies Prisma.WorkItemSelect;

const SUBTASK_TASK_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  estimate: true,
  deadline: true,
  assignee: PERSON,
  workItem: { select: PARENT_SELECT },
} satisfies Prisma.SubtaskSelect;

type TaskRow = Prisma.WorkItemGetPayload<{ select: typeof TASK_SELECT }>;
type SubtaskTaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_TASK_SELECT }>;

interface TaskFilter {
  query: string;
  /** "mine" = việc giao cho tôi (PIC; không tính người tạo) · "all" = mọi việc trong backlog tôi xem được. */
  scope: "mine" | "all";
  /** Người của "mine" (lịch đang xem). */
  personId: string;
  /** Chỉ 1 space (null = mọi space hiện trên Lịch cá nhân, gồm việc space CRM trừ Deal — OGS-146). */
  spaceId: string | null;
  /** Chỉ các việc này (lọc "Chưa xếp lịch"): work item + subtask của nó · subtask. null = không giới hạn. */
  focus: { itemIds: string[]; subtaskIds: string[] } | null;
  limit: number;
}

/** Subtask thuộc bộ lọc focus: chính nó được chọn, hoặc việc cha được chọn (US → các subtask đại diện cho nó). */
function subtaskFocusWhere(focus: TaskFilter["focus"]): Prisma.SubtaskWhereInput {
  if (!focus) return {};
  return { OR: [{ id: { in: focus.subtaskIds } }, { workItemId: { in: focus.itemIds } }] };
}

function itemFocusWhere(focus: TaskFilter["focus"]): Prisma.WorkItemWhereInput {
  return focus ? { id: { in: focus.itemIds } } : {};
}

/** Từ khoá đã tách: tên + số thứ tự ("APP-12" → APP & 12, "12" → 12). */
interface TaskQuery {
  text: string;
  taskNumber: number | null;
  spaceKey: string | null;
}

function parseTaskQuery(query: string): TaskQuery | null {
  if (!query) return null;
  const key = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(query);
  const digits = key ? key[2] : /^\d+$/.test(query) ? query : null;
  const taskNumber = digits === null ? null : Number(digits);
  return {
    text: query,
    taskNumber: taskNumber !== null && taskNumber <= INT4_MAX ? taskNumber : null,
    spaceKey: key ? key[1].toUpperCase() : null,
  };
}

/** Tìm theo tên (không phân biệt hoa thường), mã "APP-12" hoặc số "12". */
function itemQueryWhere(query: TaskQuery | null): Prisma.WorkItemWhereInput {
  if (!query) return {};
  const byTitle: Prisma.WorkItemWhereInput = { title: { contains: query.text, mode: "insensitive" } };
  if (query.taskNumber === null) return byTitle;
  const byNumber: Prisma.WorkItemWhereInput = query.spaceKey
    ? { taskNumber: query.taskNumber, space: { key: query.spaceKey } }
    : { taskNumber: query.taskNumber };
  return { OR: [byTitle, byNumber] };
}

/** Subtask khớp theo tên / mã của chính nó, hoặc khớp việc cha (tìm "APP-10" ra các subtask của APP-10). */
function subtaskQueryWhere(query: TaskQuery | null): Prisma.SubtaskWhereInput {
  if (!query) return {};
  const byTitle: Prisma.SubtaskWhereInput = { title: { contains: query.text, mode: "insensitive" } };
  const byParent: Prisma.SubtaskWhereInput = { workItem: itemQueryWhere(query) };
  if (query.taskNumber === null) return { OR: [byTitle, byParent] };
  const byNumber: Prisma.SubtaskWhereInput = query.spaceKey
    ? { taskNumber: query.taskNumber, workItem: { space: { key: query.spaceKey } } }
    : { taskNumber: query.taskNumber };
  return { OR: [byTitle, byNumber, byParent] };
}

/** Khoá xếp hạng chung cho work item / subtask. */
interface RankKey {
  id: string;
  deadline: Date | null;
  priority: Priority;
  /** Work item: thứ tự backlog của nó · subtask: của việc cha. */
  backlogOrder: number;
  /** Thứ tự subtask trong việc cha (work item = 0). */
  order: number;
}

/** Hạn chót sớm trước (chưa có hạn xếp cuối) → ưu tiên cao trước → thứ tự backlog → thứ tự subtask. */
function compareRank(a: RankKey, b: RankKey): number {
  const deadlineA = a.deadline?.getTime() ?? Number.POSITIVE_INFINITY;
  const deadlineB = b.deadline?.getTime() ?? Number.POSITIVE_INFINITY;
  if (deadlineA !== deadlineB) return deadlineA < deadlineB ? -1 : 1;
  const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (byPriority !== 0) return byPriority;
  if (a.backlogOrder !== b.backlogOrder) return a.backlogOrder - b.backlogOrder;
  if (a.order !== b.order) return a.order - b.order;
  return a.id.localeCompare(b.id);
}

const topIds = (keys: RankKey[], limit: number): string[] =>
  limit <= 0 ? [] : [...keys].sort(compareRank).slice(0, limit).map((key) => key.id);

/** Giữ đúng thứ tự `ids` (findMany theo IN không giữ thứ tự). */
function inIdOrder<T extends { id: string }>(ids: string[], rows: T[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

/** Subtask chưa xong ("mine": giao cho tôi); việc cha thuộc space hiện trên Calendar và người xem xem được. */
function findSubtaskCandidates(access: CalendarAccess, filter: TaskFilter, query: TaskQuery | null) {
  return db.subtask.findMany({
    where: {
      status: OPEN,
      ...(filter.scope === "mine" ? { assigneeId: filter.personId } : {}),
      workItem: taskParentWhere(access, filter.spaceId),
      AND: [subtaskQueryWhere(query), subtaskFocusWhere(filter.focus)],
    },
    select: SUBTASK_CANDIDATE_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { workItem: { backlogOrder: "asc" } }, { order: "asc" }, { id: "asc" }],
    take: TASK_CANDIDATE_CAP,
  });
}

/**
 * Work item chưa xong (không gồm Epic), đã quyết định làm — việc đã chia subtask được đại diện bằng subtask của nó:
 *  - "mine": giao cho tôi (tôi là PIC) mà không còn subtask mở giao cho tôi. Người tạo / báo cáo KHÔNG tính (owner 2026-10-23).
 *  - "all": mọi việc không còn subtask mở.
 * Subtask: việc cha lọc qua taskParentWhere (cũng IN_DELIVERY).
 */
function findItemCandidates(access: CalendarAccess, filter: TaskFilter, query: TaskQuery | null) {
  const me = filter.personId;
  const scopeWhere: Prisma.WorkItemWhereInput =
    filter.scope === "mine"
      ? { assigneeId: me, subtasks: { none: { status: OPEN, assigneeId: me } } }
      : { subtasks: { none: { status: OPEN } } };
  return db.workItem.findMany({
    where: {
      status: OPEN,
      AND: [
        scopeWhere,
        calendarTaskWhere(access, filter.spaceId),
        NOT_EPIC,
        IN_DELIVERY,
        visibleWorkWhere(),
        visibleWorkItemWhere(access.actorId),
        itemQueryWhere(query),
        itemFocusWhere(filter.focus),
      ],
    },
    select: ITEM_CANDIDATE_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { backlogOrder: "asc" }, { id: "asc" }],
    take: TASK_CANDIDATE_CAP,
  });
}

/** Số liệu kèm mỗi dòng việc: phút đã làm / sắp tới (khối thời gian) + checklist (subtask) của work item. */
interface TaskExtras {
  minutes: TaskMinutes;
  checklists: Map<string, CalendarChecklistCount>;
}

const NO_CHECKLIST: CalendarChecklistCount = { done: 0, total: 0 };

function timeFields(minutes: CalendarMinutes | undefined) {
  const { spentMinutes, upcomingMinutes } = minutes ?? NO_MINUTES;
  return { scheduledMinutes: spentMinutes + upcomingMinutes, spentMinutes, upcomingMinutes };
}

function toItemTask(row: TaskRow, extras: TaskExtras): CalendarTask {
  return {
    id: row.id,
    key: itemKey(row),
    title: row.title,
    status: row.status,
    type: row.workItemType,
    assignee: row.assignee,
    estimate: row.estimate,
    deadline: row.deadline ? dateOnly(row.deadline) : null,
    deadlineTime: dueTimeOf(row.deadlineAt),
    ...timeFields(extras.minutes.items.get(row.id)),
    checklist: extras.checklists.get(row.id) ?? NO_CHECKLIST,
    kind: "item",
    atRisk: row.atRisk,
    riskNote: row.riskNote,
  };
}

function toSubtaskTask(row: SubtaskTaskRow, extras: TaskExtras): CalendarTask {
  return {
    id: row.id,
    key: subtaskKey(row),
    title: row.title,
    status: row.status,
    type: null,
    assignee: row.assignee,
    estimate: row.estimate,
    deadline: row.deadline ? dateOnly(row.deadline) : null,
    ...timeFields(extras.minutes.subtasks.get(row.id)),
    checklist: null,
    kind: "subtask",
    parent: { ...toParent(row.workItem), checklist: extras.checklists.get(row.workItem.id) ?? NO_CHECKLIST },
  };
}

async function loadItemRows(ids: string[]): Promise<TaskRow[]> {
  if (ids.length === 0) return [];
  return inIdOrder(ids, await db.workItem.findMany({ where: { id: { in: ids } }, select: TASK_SELECT }));
}

async function loadSubtaskRows(ids: string[]): Promise<SubtaskTaskRow[]> {
  if (ids.length === 0) return [];
  return inIdOrder(ids, await db.subtask.findMany({ where: { id: { in: ids } }, select: SUBTASK_TASK_SELECT }));
}

/**
 * Việc để xếp lịch, `assigneeIds` null = mọi người. Ưu tiên SUBTASK (việc cụ thể đang làm): subtask chưa
 * xong trước, rồi tới work item chưa xong không còn subtask mở của cùng những người đó. Mỗi nhóm xếp
 * hạn chót → độ ưu tiên → thứ tự backlog; tổng cộng tối đa `limit` dòng.
 */
export async function findCalendarTasks(access: CalendarAccess, filter: TaskFilter): Promise<CalendarTask[]> {
  // Prisma không sắp theo thứ tự ưu tiên tuỳ ý (enum Priority: CRITICAL đứng cuối) → lấy cột nhẹ,
  // xếp hạng ở đây rồi mới lấy chi tiết đúng số dòng cần.
  const query = parseTaskQuery(filter.query);
  const [subtasks, items] = await Promise.all([
    findSubtaskCandidates(access, filter, query),
    findItemCandidates(access, filter, query),
  ]);
  const visible = await visibleWorkItemIds([...items, ...subtasks.map((row) => row.workItem)], access.actorId);
  const subtaskIds = topIds(
    subtasks
      .filter((row) => visible.has(row.workItem.id))
      .map((row) => ({ ...row, backlogOrder: row.workItem.backlogOrder })),
    filter.limit,
  );
  const itemIds = topIds(
    items.filter((row) => visible.has(row.id)).map((row) => ({ ...row, order: 0 })),
    filter.limit - subtaskIds.length,
  );
  // Checklist: của work item trong danh sách + của việc cha các subtask (đã biết từ ứng viên).
  const chosen = new Set(subtaskIds);
  const parentIds = subtasks.filter((row) => chosen.has(row.id)).map((row) => row.workItem.id);
  const [subtaskRows, itemRows, minutes, checklists] = await Promise.all([
    loadSubtaskRows(subtaskIds),
    loadItemRows(itemIds),
    findTaskMinutes(access, { itemIds, subtaskIds }),
    findChecklistCounts([...itemIds, ...parentIds]),
  ]);
  const extras: TaskExtras = { minutes, checklists };
  return [...subtaskRows.map((row) => toSubtaskTask(row, extras)), ...itemRows.map((row) => toItemTask(row, extras))];
}
