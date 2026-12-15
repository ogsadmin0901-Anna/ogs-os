import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { userHasOwnedPermission } from "@/lib/permissions";
import { isOwnedBy } from "@/lib/space-decision";
import { ActionError } from "@/lib/action-error";
import { assertUsableItem, canEditBlock, visibleWorkItemIds, type CalendarAccess, type SecuredWorkItem } from "@/lib/time-block-access";
import { ITEM_TYPE, PERSON, PERSON_AVATAR, SPACE_KEY, dateOnly, itemKey } from "@/lib/time-block-queries";
import { findTaskMinutes, NO_MINUTES } from "@/lib/time-block-task-minutes";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import type {
  CalendarChecklistItem,
  CalendarTaskDetail,
  CalendarTaskEvent,
  CalendarTaskRef,
} from "@/lib/time-block-types";
import { CALENDAR_TASK_EVENTS_MAX } from "@/lib/validations/time-block";

// Chi tiết 1 việc trên Calendar (work item hoặc subtask): tiến độ (trạng thái), checklist (= subtask của work item;
// subtask → subtask của việc cha), Ước lượng / Đã làm / Còn lại / Sắp tới, các khối thời gian của việc.
// File THƯỜNG — chỉ server action (src/actions/calendar-tasks.ts) gọi, SAU requireCalendarAccess.
// Quyền xem theo security level của work item (subtask theo việc cha); sửa = "Sửa việc của người khác" của space, hoặc
// "Sửa việc của mình" khi người xem tạo / được giao / phụ trách việc (subtask: chính subtask hoặc việc cha).

/** Đọc tối đa ngần này khối để đếm (đã lọc quyền); trả về CALENDAR_TASK_EVENTS_MAX khối mới nhất. */
const EVENT_FETCH_CAP = 500;
const TASK_NOT_FOUND = "Không tìm thấy công việc này (hoặc bạn không có quyền xem)";
export const TASK_READ_ONLY = "Bạn chỉ có quyền xem — việc của người khác cần quyền “Sửa việc của người khác” của space";

const CHECKLIST_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  estimate: true,
  progress: true,
  assignee: PERSON_AVATAR,
} satisfies Prisma.SubtaskSelect;

const ROOT_ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  progress: true,
  deadline: true,
  deadlineAt: true,
  spaceId: true,
  securityLevelId: true,
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  space: SPACE_KEY,
  workItemType: ITEM_TYPE,
  assignee: PERSON,
  subtasks: { select: CHECKLIST_SELECT, orderBy: [{ order: "asc" }, { createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  estimate: true,
  progress: true,
  deadline: true,
  reporterId: true,
  assigneeId: true,
  assignee: PERSON,
  workItem: { select: ROOT_ITEM_SELECT },
} satisfies Prisma.SubtaskSelect;

const SECURED = { select: { id: true, securityLevelId: true } } as const;

const EVENT_SELECT = {
  id: true,
  startAt: true,
  endAt: true,
  userId: true,
  createdById: true,
  spaceId: true,
  user: PERSON,
  workItem: SECURED,
  subtask: { select: { id: true, title: true, taskNumber: true, workItem: SECURED } },
} satisfies Prisma.TimeBlockSelect;

type RootItem = Prisma.WorkItemGetPayload<{ select: typeof ROOT_ITEM_SELECT }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;
type EventRow = Prisma.TimeBlockGetPayload<{ select: typeof EVENT_SELECT }>;

/** Việc gốc (work item) + subtask đang xem (nếu là subtask) — đã kiểm space truy cập được + người xem thấy được. */
export interface LoadedTask {
  ref: CalendarTaskRef;
  item: RootItem;
  subtask: SubtaskRow | null;
}

const subtaskKeyOf = (item: RootItem, taskNumber: number | null) => itemKey({ taskNumber, space: item.space });

/** Cùng 1 câu cho "không có" và "không được xem" → không lộ sự tồn tại của việc bị giới hạn. */
function assertVisible(access: CalendarAccess, item: RootItem | null | undefined): Promise<RootItem> {
  return assertUsableItem(access, item, TASK_NOT_FOUND);
}

export async function loadCalendarTask(access: CalendarAccess, ref: CalendarTaskRef): Promise<LoadedTask> {
  if (ref.kind === "item") {
    const item = await db.workItem.findUnique({ where: { id: ref.id }, select: ROOT_ITEM_SELECT });
    return { ref, item: await assertVisible(access, item), subtask: null };
  }
  const subtask = await db.subtask.findUnique({ where: { id: ref.id }, select: SUBTASK_SELECT });
  return { ref, item: await assertVisible(access, subtask?.workItem), subtask };
}

/**
 * Quyền đổi trạng thái / checklist (Admin / Owner luôn được): "Sửa việc của người khác" của space chứa việc, hoặc "Sửa
 * việc của mình" khi người xem là reporter / assignee / owner của việc — subtask: của chính subtask hoặc của việc cha
 * (như assertSubtaskAccess).
 */
export async function canEditCalendarTask(access: CalendarAccess, task: LoadedTask): Promise<boolean> {
  const { item, subtask } = task;
  if (!item.spaceId) return false;
  const isOwn = isOwnedBy(access.actorId, item.reporterId, item.assigneeId, item.ownerId, subtask?.reporterId, subtask?.assigneeId);
  return userHasOwnedPermission(access.actorId, item.spaceId, "issue.edit", isOwn);
}

function toChecklist(item: RootItem): CalendarChecklistItem[] {
  return item.subtasks.map((row) => ({
    id: row.id,
    key: subtaskKeyOf(item, row.taskNumber),
    title: row.title,
    status: row.status,
    assignee: row.assignee,
    estimate: row.estimate,
    progress: row.progress,
  }));
}

/** Tổng ước lượng (giờ) của các subtask có ước lượng — null khi không subtask nào có. */
function subtaskEstimate(item: RootItem): number | null {
  const hours = item.subtasks.map((row) => row.estimate ?? 0).filter((value) => value > 0);
  return hours.length > 0 ? hours.reduce((sum, value) => sum + value, 0) : null;
}

function eventLinkedItems(row: EventRow): SecuredWorkItem[] {
  const items: SecuredWorkItem[] = row.workItem ? [row.workItem] : [];
  const parent = row.subtask?.workItem;
  return parent && parent.id !== row.workItem?.id ? [...items, parent] : items;
}

/** Khối của việc, mới nhất trước; bỏ khối người xem không được thấy (như "Bận" trên lịch). */
export async function findTaskEvents(
  access: CalendarAccess,
  task: LoadedTask,
): Promise<{ events: CalendarTaskEvent[]; eventCount: number }> {
  const link = task.subtask ? { subtaskId: task.subtask.id } : { workItemId: task.item.id };
  const rows = await db.timeBlock.findMany({
    where: link,
    select: EVENT_SELECT,
    orderBy: [{ startAt: "desc" }, { id: "asc" }],
    take: EVENT_FETCH_CAP,
  });
  const visible = await visibleWorkItemIds(rows.flatMap(eventLinkedItems), access.actorId);
  const shown = rows.filter((row) => eventLinkedItems(row).every((item) => visible.has(item.id)));
  const events = shown.slice(0, CALENDAR_TASK_EVENTS_MAX).map((row) => ({
    id: row.id,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    user: row.user,
    canEdit: canEditBlock(access, row),
    subtask: row.subtask
      ? { id: row.subtask.id, key: subtaskKeyOf(task.item, row.subtask.taskNumber), title: row.subtask.title }
      : null,
  }));
  return { events, eventCount: shown.length };
}

/** Chi tiết đầy đủ của 1 việc đã kiểm quyền xem (loadCalendarTask). */
export async function buildCalendarTaskDetail(access: CalendarAccess, task: LoadedTask): Promise<CalendarTaskDetail> {
  const { item, subtask } = task;
  const ids = subtask ? { itemIds: [], subtaskIds: [subtask.id] } : { itemIds: [item.id], subtaskIds: [] };
  const [minutes, { events, eventCount }, canEdit] = await Promise.all([
    findTaskMinutes(access, ids),
    findTaskEvents(access, task),
    canEditCalendarTask(access, task),
  ]);
  const base = {
    workItemId: item.id,
    spaceId: item.spaceId,
    checklist: toChecklist(item),
    events,
    eventCount,
    canEdit,
    readOnlyReason: canEdit ? null : TASK_READ_ONLY,
  };
  if (subtask) {
    return {
      ...base,
      ref: task.ref,
      key: subtaskKeyOf(item, subtask.taskNumber),
      title: subtask.title,
      status: subtask.status,
      type: null,
      assignee: subtask.assignee,
      estimate: subtask.estimate,
      progress: subtask.progress,
      subtaskEstimate: null,
      deadline: subtask.deadline ? dateOnly(subtask.deadline) : null,
      parent: { id: item.id, key: itemKey(item), title: item.title },
      time: minutes.subtasks.get(subtask.id) ?? NO_MINUTES,
      subtaskTime: null,
    };
  }
  return {
    ...base,
    ref: task.ref,
    key: itemKey(item),
    title: item.title,
    status: item.status,
    type: item.workItemType,
    assignee: item.assignee,
    estimate: item.estimate,
    progress: item.progress,
    subtaskEstimate: subtaskEstimate(item),
    deadline: item.deadline ? dateOnly(item.deadline) : null,
    deadlineTime: dueTimeOf(item.deadlineAt),
    parent: null,
    time: minutes.items.get(item.id) ?? NO_MINUTES,
    subtaskTime: item.subtasks.length > 0 ? (minutes.itemSubtasks.get(item.id) ?? NO_MINUTES) : null,
  };
}
