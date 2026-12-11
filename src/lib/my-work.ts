import "server-only";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { calendarWeekStart, vnInstant, vnToday } from "@/lib/calendar-time";
import { splitBlockSeconds } from "@/lib/calendar-task-metrics";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { readableSpaceWhere, readableWorkItemWhere, securityLevelWhere, type AuthzSession } from "@/lib/authz";
import { visibleWorkItemWhere } from "@/lib/time-block-access";
import { ITEM_TYPE, NOT_EPIC, OPEN, PERSON, dateOnly, itemKey } from "@/lib/time-block-queries";
import { findChecklistCounts, findTaskMinutesAcrossSpaces, NO_MINUTES } from "@/lib/time-block-task-minutes";
import type { CalendarChecklistCount, CalendarMinutes } from "@/lib/time-block-types";
import type { WaitingTargets } from "@/lib/waiting/waiting-load";
import {
  MY_WORK_OPEN_CAP,
  type MyWorkData,
  type MyWorkNamed,
  type MyWorkScope,
  type MyWorkDoneEntry,
  type MyWorkEntry,
  type MyWorkItemEntry,
  type MyWorkNextBlock,
  type MyWorkSubtaskEntry,
} from "@/lib/my-work-types";

// "Việc của tôi" (/my-tasks): work item (không gồm Epic) + subtask CHƯA XONG giao cho tôi, ở mọi space tôi còn là thành
// viên (ADMIN: mọi space), qua security level, chỉ việc đã quyết định làm (IN_DELIVERY — đề xuất ở Discovery không phải
// việc của tôi). Subtask theo quyền + Discovery của việc cha. Mỗi việc kèm số liệu thời gian từ khối trên Calendar của
// space đó (src/lib/time-block-task-minutes.ts — cùng luật với Calendar) + checklist + khối kế tiếp.
// Server-only, không "use server" (page gọi thẳng sau requireAuth). Mọi truy vấn có trần; vượt trần → log + cờ `capped`.
// OGS-56: phạm vi xem (`query.assignees` — Team / Toàn công ty, kiểm quyền ở src/lib/my-work-scope.ts) + việc chờ tôi duyệt
// (`query.waiting` — tập tab "Chờ tôi", không lọc theo người được giao / trạng thái / Discovery) + dự án, khách hàng, người làm.

/** Trần số việc / subtask mở lấy về (mỗi loại). */
const OPEN_CAP = MY_WORK_OPEN_CAP;
/** Trần khối chưa kết thúc (tìm khối kế tiếp) và khối của tôi trong tuần. */
const NEXT_BLOCK_CAP = 2000;
const WEEK_BLOCK_CAP = 1000;
const DONE_LIMIT = 10;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;

const SPACE_SELECT = { select: { id: true, key: true, name: true } } as const;
const SPRINT_SELECT = { select: { id: true, name: true } } as const;
const NAMED_SELECT = { select: { id: true, name: true } } as const;
/** Dự án của Epic (SpaceProjectEpic → SpaceProject) — chỉ tên. */
const PROJECT_OF = { select: { project: NAMED_SELECT } } as const;
/** Khách gắn qua bảng nối (OGS-61) — dùng khi việc chưa có `customer` trực tiếp; lấy khách gắn sớm nhất. */
const LINKED_CUSTOMER = { select: { customer: NAMED_SELECT }, orderBy: { createdAt: "asc" }, take: 1 } as const;
/** Việc cha (Epic) kèm dự án của nó. */
const PARENT_SELECT = {
  select: { id: true, title: true, taskNumber: true, taskCode: true, space: { select: { key: true } }, projectGroup: PROJECT_OF },
} as const;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  deadline: true,
  space: SPACE_SELECT,
  sprint: SPRINT_SELECT,
  workItemType: ITEM_TYPE,
  parent: PARENT_SELECT,
  assignee: PERSON,
  customer: NAMED_SELECT,
  crmCustomerLinks: LINKED_CUSTOMER,
  projectGroup: PROJECT_OF,
  // Giai đoạn việc agent làm (Chờ duyệt / Chờ phát hành… — lib/work-stage-model.ts).
  ...STAGE_SELECT,
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  taskNumber: true,
  estimate: true,
  deadline: true,
  assignee: PERSON,
  workItem: {
    select: {
      id: true,
      title: true,
      taskNumber: true, taskCode: true,
      deadline: true,
      space: SPACE_SELECT,
      sprint: SPRINT_SELECT,
      customer: NAMED_SELECT,
      crmCustomerLinks: LINKED_CUSTOMER,
      projectGroup: PROJECT_OF,
      parent: { select: { projectGroup: PROJECT_OF } },
    },
  },
} satisfies Prisma.SubtaskSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;

/** Work item tôi xem được (thành viên space + security level), thuộc 1 space, đã quyết định làm, không phải đề xuất PO chưa duyệt. */
function myReadableItemWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  return { AND: [readableWorkItemWhere(session), IN_DELIVERY, visibleWorkWhere(), { spaceId: { not: null } }] };
}

/**
 * Phạm vi "Toàn công ty" (OGS-141 — người gọi đã kiểm quyền "Xem tất cả việc"): việc ở MỌI space, kể cả space tôi chưa là thành viên
 * (như Admin hệ thống trước đây); Mức bảo mật vẫn áp (việc có Mức bảo mật chỉ xem ở màn Tất cả việc). Phạm vi khác: như cũ.
 */
function scopeItemWhere(session: AuthzSession, companyWide: boolean): Prisma.WorkItemWhereInput {
  if (!companyWide) return myReadableItemWhere(session);
  return { AND: [securityLevelWhere(session.user.id), IN_DELIVERY, visibleWorkWhere(), { spaceId: { not: null } }] };
}

function warnCapped(what: string, cap: number) {
  console.warn(`[my-work] ${what} vượt trần ${cap} — chỉ dùng ${cap} dòng đầu`);
}

/** Cắt về `cap` dòng (đã lấy cap + 1 để biết có vượt không). */
function capRows<T>(rows: T[], cap: number, what: string): { rows: T[]; capped: boolean } {
  if (rows.length <= cap) return { rows, capped: false };
  warnCapped(what, cap);
  return { rows: rows.slice(0, cap), capped: true };
}

/**
 * Phạm vi tải: `assignees` = người được giao (Của tôi: [tôi]; Team: thành viên team; "all" = Toàn công ty — mọi việc đọc được);
 * `waiting` = việc chờ tôi duyệt (luôn kèm, ở mọi phạm vi). Người gọi đã kiểm quyền phạm vi.
 */
export interface MyWorkQuery {
  scope: MyWorkScope;
  assignees: readonly string[] | "all";
  waiting: WaitingTargets;
  /** Toàn công ty (OGS-141): đọc việc ở mọi space, không chỉ space tôi là thành viên — người gọi đã kiểm quyền. */
  companyWide?: boolean;
}

const ORDER_BY_DEADLINE = [{ deadline: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }, { id: "asc" }] as const;

const assigneeWhere = (assignees: MyWorkQuery["assignees"]) => (assignees === "all" ? {} : { assigneeId: { in: [...assignees] } });

function findOpenItems(session: AuthzSession, assignees: MyWorkQuery["assignees"], companyWide: boolean) {
  return db.workItem.findMany({
    where: { AND: [scopeItemWhere(session, companyWide), NOT_EPIC, { status: OPEN }, assigneeWhere(assignees)] },
    select: ITEM_SELECT,
    orderBy: [...ORDER_BY_DEADLINE],
    take: OPEN_CAP + 1,
  });
}

function findOpenSubtasks(session: AuthzSession, assignees: MyWorkQuery["assignees"], companyWide: boolean) {
  return db.subtask.findMany({
    where: { AND: [{ status: OPEN, workItem: scopeItemWhere(session, companyWide) }, assigneeWhere(assignees)] },
    select: SUBTASK_SELECT,
    orderBy: [...ORDER_BY_DEADLINE],
    take: OPEN_CAP + 1,
  });
}

/** Việc chờ tôi duyệt (đúng tập tab "Chờ tôi" — đã lọc quyền đọc ở đó, ở đây kiểm lại readableWorkItemWhere). */
async function findWaitingItems(session: AuthzSession, ids: readonly string[]): Promise<ItemRow[]> {
  if (ids.length === 0) return [];
  return db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { spaceId: { not: null } }, { id: { in: [...ids] } }] },
    select: ITEM_SELECT,
    orderBy: [...ORDER_BY_DEADLINE],
    take: OPEN_CAP,
  });
}

async function findWaitingSubtasks(session: AuthzSession, ids: readonly string[]): Promise<SubtaskRow[]> {
  if (ids.length === 0) return [];
  return db.subtask.findMany({
    where: { id: { in: [...ids] }, workItem: readableWorkItemWhere(session) },
    select: SUBTASK_SELECT,
    orderBy: [...ORDER_BY_DEADLINE],
    take: OPEN_CAP,
  });
}

/** Ghép 2 danh sách theo id (giữ thứ tự, không trùng). */
function mergeById<T extends { id: string }>(first: readonly T[], second: readonly T[]): T[] {
  const seen = new Set(first.map((row) => row.id));
  return [...first, ...second.filter((row) => !seen.has(row.id))];
}

const named = (value: MyWorkNamed | null | undefined): MyWorkNamed | null => (value ? { id: value.id, name: value.name } : null);

// ---------- Khối kế tiếp ----------

const NEXT_BLOCK_SELECT = {
  startAt: true,
  endAt: true,
  spaceId: true,
  workItemId: true,
  subtaskId: true,
  user: PERSON,
  workItem: { select: { spaceId: true } },
  subtask: { select: { workItem: { select: { spaceId: true } } } },
} satisfies Prisma.TimeBlockSelect;

type NextBlockRow = Prisma.TimeBlockGetPayload<{ select: typeof NEXT_BLOCK_SELECT }>;

interface NextBlocks {
  items: Map<string, MyWorkNextBlock>;
  subtasks: Map<string, MyWorkNextBlock>;
}

/** Khối thuộc space của chính việc (subtask: space của việc cha) — cùng luật với số liệu thời gian. */
const inTaskSpace = (row: NextBlockRow) => row.spaceId === (row.subtask?.workItem.spaceId ?? row.workItem?.spaceId);

const toNextBlock = (row: NextBlockRow): MyWorkNextBlock => ({
  startAt: row.startAt.toISOString(),
  endAt: row.endAt.toISOString(),
  user: row.user,
});

/**
 * Khối sớm nhất chưa kết thúc (đang diễn ra hoặc sắp tới) của mỗi việc — mọi người, như Calendar. Work item gồm cả khối
 * gắn subtask của nó. Bỏ khối gắn việc tôi không được xem (security level của việc gắn + việc cha của subtask).
 */
async function findNextBlocks(viewerId: string, itemIds: string[], subtaskIds: string[], now: Date): Promise<NextBlocks> {
  const result: NextBlocks = { items: new Map(), subtasks: new Map() };
  if (itemIds.length === 0 && subtaskIds.length === 0) return result;
  const visible = visibleWorkItemWhere(viewerId);
  const rows = await db.timeBlock.findMany({
    where: {
      endAt: { gt: now },
      OR: [{ workItemId: { in: itemIds } }, { subtaskId: { in: subtaskIds } }],
      AND: [
        { OR: [{ workItemId: null }, { workItem: visible }] },
        { OR: [{ subtaskId: null }, { subtask: { workItem: visible } }] },
      ],
    },
    select: NEXT_BLOCK_SELECT,
    orderBy: [{ startAt: "asc" }, { endAt: "asc" }, { id: "asc" }],
    take: NEXT_BLOCK_CAP + 1,
  });
  const { rows: kept } = capRows(rows, NEXT_BLOCK_CAP, "khối chưa kết thúc");
  const wantedItems = new Set(itemIds);
  const wantedSubtasks = new Set(subtaskIds);
  for (const row of kept) {
    if (!inTaskSpace(row)) continue;
    if (row.workItemId && wantedItems.has(row.workItemId) && !result.items.has(row.workItemId)) {
      result.items.set(row.workItemId, toNextBlock(row));
    }
    if (row.subtaskId && wantedSubtasks.has(row.subtaskId) && !result.subtasks.has(row.subtaskId)) {
      result.subtasks.set(row.subtaskId, toNextBlock(row));
    }
  }
  return result;
}

// ---------- Giờ đã làm tuần này ----------

/** Phút đã làm (phần đã diễn ra) trên lịch của tôi từ T2 00:00 tuần này tới `now`, ở các space tôi xem được. */
async function findWeekSpentMinutes(session: AuthzSession, weekStart: Date, now: Date): Promise<number> {
  const rows = await db.timeBlock.findMany({
    where: { AND: [readableSpaceWhere(session), { userId: session.user.id, startAt: { gte: weekStart, lt: now } }] },
    select: { startAt: true, endAt: true },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: WEEK_BLOCK_CAP + 1,
  });
  const { rows: kept } = capRows(rows, WEEK_BLOCK_CAP, "khối của tôi trong tuần");
  const seconds = kept.reduce((sum, row) => sum + splitBlockSeconds(row.startAt, row.endAt, now).spentSeconds, 0);
  return Math.floor(seconds / SECONDS_PER_MINUTE);
}

// ---------- Vừa hoàn thành ----------

async function findRecentlyDone(session: AuthzSession): Promise<MyWorkDoneEntry[]> {
  const userId = session.user.id;
  const [items, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [myReadableItemWhere(session), NOT_EPIC, { assigneeId: userId, status: "DONE" }] },
      select: { id: true, title: true, taskNumber: true, taskCode: true, updatedAt: true, space: SPACE_SELECT },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: DONE_LIMIT,
    }),
    db.subtask.findMany({
      where: { assigneeId: userId, status: "DONE", workItem: myReadableItemWhere(session) },
      select: {
        id: true,
        title: true,
        taskNumber: true,
        updatedAt: true,
        workItem: { select: { id: true, title: true, taskNumber: true, taskCode: true, space: SPACE_SELECT } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: DONE_LIMIT,
    }),
  ]);
  const done: MyWorkDoneEntry[] = [
    ...items.flatMap((row): MyWorkDoneEntry[] =>
      row.space
        ? [{ kind: "item", id: row.id, key: itemKey(row), title: row.title, space: row.space, parent: null, workItemId: row.id, doneAt: row.updatedAt.toISOString() }]
        : [],
    ),
    ...subtasks.flatMap((row): MyWorkDoneEntry[] => {
      const parent = row.workItem;
      if (!parent.space) return [];
      return [{
        kind: "subtask",
        id: row.id,
        key: itemKey({ taskNumber: row.taskNumber, space: parent.space }),
        title: row.title,
        space: parent.space,
        parent: { id: parent.id, key: itemKey(parent), title: parent.title },
        workItemId: parent.id,
        doneAt: row.updatedAt.toISOString(),
      }];
    }),
  ];
  return done.sort((a, b) => (a.doneAt === b.doneAt ? 0 : a.doneAt < b.doneAt ? 1 : -1)).slice(0, DONE_LIMIT);
}

// ---------- Ghép dữ liệu ----------

/** Ước lượng − Đã làm: phần còn lại (không âm) + phần vượt. */
function timeFields(estimate: number | null, minutes: CalendarMinutes | undefined) {
  const { spentMinutes, upcomingMinutes } = minutes ?? NO_MINUTES;
  const estimateMinutes = estimate !== null && Number.isFinite(estimate) && estimate > 0 ? Math.round(estimate * MINUTES_PER_HOUR) : null;
  const diff = estimateMinutes === null ? null : estimateMinutes - spentMinutes;
  return {
    estimate: estimateMinutes === null ? null : estimate,
    spentMinutes,
    upcomingMinutes,
    remainingMinutes: diff === null ? null : Math.max(0, diff),
    overrunMinutes: diff !== null && diff < 0 ? -diff : 0,
  };
}

interface Extras {
  minutes: Awaited<ReturnType<typeof findTaskMinutesAcrossSpaces>>;
  checklists: Map<string, CalendarChecklistCount>;
  next: NextBlocks;
  waitingItems: ReadonlySet<string>;
  waitingSubtasks: ReadonlySet<string>;
}

const NO_CHECKLIST: CalendarChecklistCount = { done: 0, total: 0 };

function toItemEntry(row: ItemRow, extras: Extras): MyWorkItemEntry | null {
  if (!row.space) return null;
  return {
    kind: "item",
    id: row.id,
    key: itemKey(row),
    title: row.title,
    status: row.status,
    priority: row.priority,
    type: row.workItemType,
    space: row.space,
    sprint: row.sprint,
    epic: row.parent ? { id: row.parent.id, key: itemKey(row.parent), title: row.parent.title } : null,
    // Dự án qua Epic cha; việc là Epic gắn dự án thì lấy thẳng.
    project: named(row.projectGroup?.project ?? row.parent?.projectGroup?.project),
    customer: named(row.customer ?? row.crmCustomerLinks[0]?.customer),
    assignee: named(row.assignee),
    waitingForMe: extras.waitingItems.has(row.id),
    deadline: row.deadline ? dateOnly(row.deadline) : null,
    deadlineFromParent: false,
    checklist: extras.checklists.get(row.id) ?? NO_CHECKLIST,
    ...timeFields(row.estimate, extras.minutes.items.get(row.id)),
    nextBlock: extras.next.items.get(row.id) ?? null,
    workItemId: row.id,
    workStage: stageOfRow(row),
  };
}

function toSubtaskEntry(row: SubtaskRow, extras: Extras): MyWorkSubtaskEntry | null {
  const parent = row.workItem;
  if (!parent.space) return null;
  const deadline = row.deadline ?? parent.deadline;
  return {
    kind: "subtask",
    id: row.id,
    key: itemKey({ taskNumber: row.taskNumber, space: parent.space }),
    title: row.title,
    status: row.status,
    priority: row.priority,
    space: parent.space,
    sprint: parent.sprint,
    parent: { id: parent.id, key: itemKey(parent), title: parent.title },
    project: named(parent.projectGroup?.project ?? parent.parent?.projectGroup?.project),
    customer: named(parent.customer ?? parent.crmCustomerLinks[0]?.customer),
    assignee: named(row.assignee),
    waitingForMe: extras.waitingSubtasks.has(row.id),
    deadline: deadline ? dateOnly(deadline) : null,
    deadlineFromParent: row.deadline === null && parent.deadline !== null,
    ...timeFields(row.estimate, extras.minutes.subtasks.get(row.id)),
    nextBlock: extras.next.subtasks.get(row.id) ?? null,
    workItemId: parent.id,
  };
}

/**
 * Dữ liệu trang "Việc của tôi" của người đăng nhập (`session` từ requireAuth). Tối đa ~9 truy vấn cố định — không N+1:
 * việc mở + subtask mở → (phút theo khối · checklist · khối kế tiếp) song song; giờ tuần này + vừa xong song song.
 */
export async function loadMyWork(session: AuthzSession, query: MyWorkQuery, now: Date = new Date()): Promise<MyWorkData> {
  const today = vnToday(now);
  const weekStart = calendarWeekStart(today);
  const [itemResult, subtaskResult, waitingItemRows, waitingSubtaskRows, weekSpentMinutes, recentlyDone] = await Promise.all([
    findOpenItems(session, query.assignees, query.companyWide === true).then((rows) => capRows(rows, OPEN_CAP, "work item mở")),
    findOpenSubtasks(session, query.assignees, query.companyWide === true).then((rows) => capRows(rows, OPEN_CAP, "subtask mở")),
    findWaitingItems(session, query.waiting.itemIds),
    findWaitingSubtasks(session, query.waiting.subtaskIds),
    findWeekSpentMinutes(session, vnInstant(weekStart, 0), now),
    findRecentlyDone(session),
  ]);
  const itemRows = mergeById(itemResult.rows, waitingItemRows);
  const subtaskRows = mergeById(subtaskResult.rows, waitingSubtaskRows);
  const itemIds = itemRows.map((row) => row.id);
  const subtaskIds = subtaskRows.map((row) => row.id);
  const [minutes, checklists, next] = await Promise.all([
    findTaskMinutesAcrossSpaces(session.user.id, { itemIds, subtaskIds }, now),
    findChecklistCounts(itemIds),
    findNextBlocks(session.user.id, itemIds, subtaskIds, now),
  ]);
  const extras: Extras = {
    minutes,
    checklists,
    next,
    waitingItems: new Set(query.waiting.itemIds),
    waitingSubtasks: new Set(query.waiting.subtaskIds),
  };
  const entries: MyWorkEntry[] = [
    ...itemRows.flatMap((row) => toItemEntry(row, extras) ?? []),
    ...subtaskRows.flatMap((row) => toSubtaskEntry(row, extras) ?? []),
  ];
  return {
    scope: query.scope,
    today,
    weekStart,
    loadedAt: now.toISOString(),
    entries,
    weekSpentMinutes,
    recentlyDone,
    capped: itemResult.capped || subtaskResult.capped,
  };
}
