import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, weekDays, weekRange, type Ymd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { hoursToMinutes } from "@/lib/calendar-task-metrics";
import {
  accessibleSpaceIds,
  calendarItemWhere,
  viewableUserIds,
  visibleWorkItemIds,
  visibleWorkItemWhere,
  type CalendarAccess,
  type SecuredWorkItem,
} from "@/lib/time-block-access";
import { ITEM_TYPE, OPEN, PERSON_AVATAR, SPACE_KEY, dateOnly, itemKey, subtaskKey } from "@/lib/time-block-queries";
import { taskPercent, weekReasons } from "@/lib/work-week/progress";
import { weekSprintWhere } from "@/lib/work-week/sprint-scope";
import {
  collectPeople,
  isOverdue,
  minutesByTask,
  pickProduct,
  placeBlockSpan,
  resolveBlockTask,
  sortProductTasks,
  summarizeProductWeek,
  taskRefKey,
} from "@/lib/product-week/model";
import { ALL_PRODUCTS, ALL_PRODUCTS_LABEL } from "@/lib/product-week/types";
import type { ProductWeekBlock, ProductWeekSprintGoal, ProductWeekTask, ProductWeekView } from "@/lib/product-week/types";
import { canSeeEventOf } from "@/lib/time-block-product";
import { allowedSpaceTypeWhere } from "@/lib/rbac/project-gate-model";

// Calendar → "Theo sản phẩm" (src/lib/product-week/types.ts). Server-only, gọi SAU requireCalendarAccess.
// Việc THUỘC sản phẩm P: work item có productId = P, hoặc chưa gắn sản phẩm (productId null) mà việc cha (Epic) có
// productId = P — không gồm chính Epic / Deal; đã quyết định làm (IN_DELIVERY); chỉ space hiện trên Calendar người XEM
// truy cập được + xem được (security level). Subtask của các việc đó là 1 dòng riêng (PIC = người được giao subtask).
// Việc TRONG tuần (như Công việc tuần — weekReasons): THUỘC SPRINT của tuần (weekSprintWhere — owner 2026-11-03, việc
// ngoài sprint không hiện, kể cả khối lịch của chúng) và chưa xong / có khối lịch trong tuần (của bất kỳ ai) / hạn chót
// trong tuần / chuyển sang DONE trong tuần (subtask: DONE + sửa lần cuối trong tuần).
// Không N+1: mỗi bước 1 truy vấn cho cả lô.

/** Trần số việc mỗi loại (work item / subtask) trong 1 tuần của 1 sản phẩm. */
const TASK_CAP = 300;
/** "Tất cả sản phẩm": mọi sản phẩm gộp lại → trần rộng hơn. */
const ALL_TASK_CAP = 1500;
/** Trần số khối lịch của sản phẩm trong 1 tuần. */
const BLOCK_CAP = 2000;
/** Trần số dòng khi đếm việc theo sản phẩm (chọn sản phẩm mặc định). */
const SIGNAL_CAP = 3000;
const DEAL_TYPE_NAME = "Deal";

const NOT_EPIC_OR_DEAL: Prisma.WorkItemWhereInput = {
  OR: [{ typeId: null }, { workItemType: { name: { notIn: [EPIC_TYPE_NAME, DEAL_TYPE_NAME] } } }],
};

/** Việc thuộc sản phẩm: của chính nó, hoặc (chưa gắn) kế thừa từ việc cha. */
export function productItemWhere(productId: string): Prisma.WorkItemWhereInput {
  return { OR: [{ productId }, { productId: null, parent: { productId } }] };
}

/** Việc có sản phẩm (trực tiếp hoặc qua việc cha). */
const HAS_PRODUCT: Prisma.WorkItemWhereInput = {
  OR: [{ productId: { not: null } }, { productId: null, parent: { productId: { not: null } } }],
};

/** 1 sản phẩm, hoặc "Tất cả sản phẩm" (mọi việc có sản phẩm — owner 2026-11-03). */
type ProductScope = { kind: "product"; productId: string } | { kind: "all" };

const scopeItemWhere = (scope: ProductScope): Prisma.WorkItemWhereInput =>
  scope.kind === "all" ? HAS_PRODUCT : productItemWhere(scope.productId);

/** Việc người xem thấy được trên Calendar (không Epic / Deal, đã quyết định làm, security level) thuộc sprint của tuần. */
function baseItemWhere(access: CalendarAccess, scope: Prisma.WorkItemWhereInput, week: WeekWindow): Prisma.WorkItemWhereInput {
  return {
    AND: [
      scope,
      calendarItemWhere(access),
      NOT_EPIC_OR_DEAL,
      IN_DELIVERY,
      visibleWorkWhere(),
      visibleWorkItemWhere(access.actorId),
      weekSprintWhere(week.dayFrom, week.dayTo, week.started),
    ],
  };
}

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

/** Work item chuyển sang DONE trong tuần (lịch sử trạng thái). */
async function doneItemIds(itemWhere: Prisma.WorkItemWhereInput, week: WeekWindow, cap: number): Promise<Set<string>> {
  const rows = await db.taskActivity.findMany({
    where: { field: "status", newValue: "DONE", createdAt: { gte: week.range.from, lt: week.range.to }, workItem: itemWhere },
    select: { workItemId: true },
    distinct: ["workItemId"],
    take: cap,
  });
  return new Set(rows.map((row) => row.workItemId));
}

// ==================== Chọn sản phẩm mặc định ====================

/**
 * Số work item trong tuần theo sản phẩm (của việc, không thì của việc cha) — chỉ để chọn sản phẩm mặc định khi URL
 * không có / sai sản phẩm. Đếm work item (không đếm subtask) để gọn: 3 truy vấn cho mọi sản phẩm.
 */
async function weekItemCountsByProduct(access: CalendarAccess, week: WeekWindow): Promise<Map<string, number>> {
  const itemWhere = baseItemWhere(access, HAS_PRODUCT, week);
  const [blocks, done] = await Promise.all([
    db.timeBlock.findMany({
      where: { startAt: { gte: week.range.from, lt: week.range.to }, workItemId: { not: null }, workItem: itemWhere },
      select: { workItemId: true },
      distinct: ["workItemId"],
      take: SIGNAL_CAP,
    }),
    doneItemIds(itemWhere, week, SIGNAL_CAP),
  ]);
  const scheduled = blocks.flatMap((block) => (block.workItemId ? [block.workItemId] : []));
  const items = await db.workItem.findMany({
    where: {
      AND: [
        itemWhere,
        {
          OR: [
            { id: { in: scheduled } },
            { deadline: { gte: week.dayFrom, lt: week.dayTo } },
            { status: OPEN },
            { id: { in: [...done] } },
          ],
        },
      ],
    },
    select: { productId: true, parent: { select: { productId: true } } },
    take: SIGNAL_CAP,
  });
  const counts = new Map<string, number>();
  for (const item of items) {
    const productId = item.productId ?? item.parent?.productId;
    if (productId) counts.set(productId, (counts.get(productId) ?? 0) + 1);
  }
  return counts;
}

// ==================== Việc + khối của 1 sản phẩm ====================

const BLOCK_SELECT = {
  id: true,
  userId: true,
  spaceId: true,
  title: true,
  startAt: true,
  endAt: true,
  workItemId: true,
  subtaskId: true,
  user: PERSON_AVATAR,
  attendees: { select: { user: PERSON_AVATAR }, orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
  workItem: { select: { id: true, securityLevelId: true } },
  subtask: { select: { workItem: { select: { id: true, securityLevelId: true } } } },
} satisfies Prisma.TimeBlockSelect;

type BlockRow = Prisma.TimeBlockGetPayload<{ select: typeof BLOCK_SELECT }>;

const PRODUCT_REF = { select: { id: true, name: true } } as const;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  deadline: true,
  progress: true,
  atRisk: true,
  riskNote: true,
  spaceId: true,
  space: SPACE_KEY,
  workItemType: ITEM_TYPE,
  assignee: PERSON_AVATAR,
  subtasks: { select: { status: true, progress: true, estimate: true } },
  product: PRODUCT_REF,
  parent: { select: { product: PRODUCT_REF } },
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  estimate: true,
  deadline: true,
  progress: true,
  updatedAt: true,
  assignee: PERSON_AVATAR,
  workItem: {
    select: {
      id: true,
      title: true,
      taskNumber: true, taskCode: true,
      spaceId: true,
      space: SPACE_KEY,
      product: PRODUCT_REF,
      parent: { select: { product: PRODUCT_REF } },
    },
  },
} satisfies Prisma.SubtaskSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;

/**
 * Khối lịch (của bất kỳ ai) trong tuần gắn việc / subtask thuộc sản phẩm + SỰ KIỆN TỰ DO gắn sản phẩm (productId, không
 * gắn việc — sự kiện gắn việc lấy sản phẩm theo việc: src/lib/time-block-product.ts). Khối nằm trọn 1 ngày → lọc startAt.
 */
function findProductBlocks(itemWhere: Prisma.WorkItemWhereInput, scope: ProductScope, week: WeekWindow): Promise<BlockRow[]> {
  const eventProduct = scope.kind === "all" ? { not: null } : scope.productId;
  return db.timeBlock.findMany({
    where: {
      startAt: { gte: week.range.from, lt: week.range.to },
      OR: [{ workItem: itemWhere }, { subtask: { workItem: itemWhere } }, { productId: eventProduct, workItemId: null, subtaskId: null }],
    },
    select: BLOCK_SELECT,
    orderBy: [{ startAt: "asc" }, { endAt: "asc" }, { id: "asc" }],
    take: BLOCK_CAP,
  });
}

interface Signals {
  scheduledItems: Set<string>;
  scheduledSubtasks: Set<string>;
  doneItems: Set<string>;
}

function findItems(itemWhere: Prisma.WorkItemWhereInput, week: WeekWindow, signals: Signals, cap: number): Promise<ItemRow[]> {
  return db.workItem.findMany({
    where: {
      AND: [
        itemWhere,
        {
          OR: [
            { id: { in: [...signals.scheduledItems] } },
            { deadline: { gte: week.dayFrom, lt: week.dayTo } },
            { status: OPEN },
            { id: { in: [...signals.doneItems] } },
          ],
        },
      ],
    },
    select: ITEM_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { backlogOrder: "asc" }, { id: "asc" }],
    take: cap,
  });
}

/** Subtask: "xong trong tuần" ≈ DONE và sửa lần cuối trong tuần (subtask không có lịch sử trạng thái). */
function findSubtasks(itemWhere: Prisma.WorkItemWhereInput, week: WeekWindow, signals: Signals, cap: number): Promise<SubtaskRow[]> {
  return db.subtask.findMany({
    where: {
      workItem: itemWhere,
      OR: [
        { id: { in: [...signals.scheduledSubtasks] } },
        { deadline: { gte: week.dayFrom, lt: week.dayTo } },
        { status: OPEN },
        { status: "DONE", updatedAt: { gte: week.range.from, lt: week.range.to } },
      ],
    },
    select: SUBTASK_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { order: "asc" }, { id: "asc" }],
    take: cap,
  });
}

interface BuildContext {
  week: WeekWindow;
  today: Ymd;
  signals: Signals;
  minutes: Map<string, number>;
}

function toItemTask(row: ItemRow, ctx: BuildContext): ProductWeekTask {
  const deadline = row.deadline ? dateOnly(row.deadline) : null;
  return {
    kind: "item",
    id: row.id,
    key: itemKey(row),
    title: row.title,
    status: row.status,
    type: row.workItemType,
    parent: null,
    spaceId: row.spaceId,
    assignee: row.assignee,
    deadline,
    progress: taskPercent({ status: row.status, manual: row.progress, subtasks: row.subtasks }),
    estimateMinutes: hoursToMinutes(row.estimate),
    weekMinutes: ctx.minutes.get(taskRefKey("item", row.id)) ?? 0,
    reasons: weekReasons(
      {
        scheduled: ctx.signals.scheduledItems.has(row.id),
        deadline,
        inSprint: true,
        status: row.status,
        doneInWeek: ctx.signals.doneItems.has(row.id),
      },
      ctx.week.weekStart,
      ctx.week.weekEnd,
    ),
    overdue: isOverdue(deadline, row.status, ctx.today),
    product: row.product ?? row.parent?.product ?? null,
    atRisk: row.atRisk,
    riskNote: row.riskNote,
  };
}

function toSubtaskTask(row: SubtaskRow, ctx: BuildContext): ProductWeekTask {
  const parent = row.workItem;
  const deadline = row.deadline ? dateOnly(row.deadline) : null;
  const doneInWeek = row.status === "DONE" && row.updatedAt >= ctx.week.range.from && row.updatedAt < ctx.week.range.to;
  return {
    kind: "subtask",
    id: row.id,
    key: subtaskKey(row) ?? itemKey(parent),
    title: row.title,
    status: row.status,
    type: null,
    parent: { id: parent.id, key: itemKey(parent), title: parent.title },
    spaceId: parent.spaceId,
    assignee: row.assignee,
    deadline,
    progress: taskPercent({ status: row.status, manual: row.progress }),
    estimateMinutes: hoursToMinutes(row.estimate),
    weekMinutes: ctx.minutes.get(taskRefKey("subtask", row.id)) ?? 0,
    reasons: weekReasons(
      {
        scheduled: ctx.signals.scheduledSubtasks.has(row.id),
        deadline,
        inSprint: true,
        status: row.status,
        doneInWeek,
      },
      ctx.week.weekStart,
      ctx.week.weekEnd,
    ),
    overdue: isOverdue(deadline, row.status, ctx.today),
    product: parent.product ?? parent.parent?.product ?? null,
  };
}

/** Việc quyết định ai xem được khối: việc gắn + việc cha của subtask (như blockLinkedItems của lưới Lịch). */
function linkedItems(row: BlockRow): SecuredWorkItem[] {
  const items: SecuredWorkItem[] = row.workItem ? [row.workItem] : [];
  const parent = row.subtask?.workItem;
  return parent && parent.id !== row.workItem?.id ? [...items, parent] : items;
}

const attendeeIdsOf = (row: BlockRow): string[] => row.attendees.map((attendee) => attendee.user.id);

/**
 * Khối người xem được thấy: mọi việc gắn khối (việc + việc cha của subtask) xem được (security level — như canSeeBlock) và
 * space của khối người xem vào được (như shapeBlocks). Sự kiện tự do (không gắn việc): như đọc lịch người khác — mình là
 * chủ / người tham gia, hoặc xem được lịch của chủ / 1 người tham gia (canSeeEventOf). Khối bị ẩn không trả về.
 */
async function visibleBlocks(rows: BlockRow[], access: CalendarAccess): Promise<BlockRow[]> {
  if (rows.length === 0) return [];
  const free = rows.filter((row) => linkedItems(row).length === 0);
  const [visible, spaces, viewable] = await Promise.all([
    visibleWorkItemIds(rows.flatMap((row) => linkedItems(row)), access.actorId),
    accessibleSpaceIds(access),
    viewableUserIds(access, free.flatMap((row) => [row.userId, ...attendeeIdsOf(row)])),
  ]);
  return rows.filter((row) => {
    const items = linkedItems(row);
    if (items.length === 0) return canSeeEventOf({ userId: row.userId, attendeeIds: attendeeIdsOf(row) }, access.actorId, viewable);
    return items.every((item) => visible.has(item.id)) && (spaces === null || row.spaceId === null || spaces.has(row.spaceId));
  });
}

function toBlock(row: BlockRow, known: { itemIds: ReadonlySet<string>; subtaskIds: ReadonlySet<string> }): ProductWeekBlock {
  return {
    id: row.id,
    userId: row.userId,
    ...placeBlockSpan(row.startAt, row.endAt),
    title: row.title,
    task: resolveBlockTask(row, known),
    attendees: row.attendees.map((attendee) => attendee.user).filter((person) => person.id !== row.userId),
  };
}

type ProductWeekContent = Pick<ProductWeekView, "people" | "tasks" | "blocks" | "summary" | "sprintGoals">;

const EMPTY_CONTENT: ProductWeekContent = {
  people: [],
  tasks: [],
  blocks: [],
  summary: { tasks: 0, done: 0, overdue: 0, avgProgress: null, scheduledMinutes: 0 },
  sprintGoals: [],
};

/** Space có sprint hiện trên Calendar: truy cập được (Admin: mọi space), không CRM / Discovery — như calendarItemWhere. */
function calendarSpaceWhere(access: CalendarAccess): Prisma.SpaceWhereInput {
  return {
    type: { notIn: ["CRM", "DISCOVERY"] },
    ...(access.isAdmin ? {} : { members: { some: { userId: access.actorId } }, AND: [allowedSpaceTypeWhere(access.blockedSpaceTypes)] }),
  };
}

/**
 * Sprint trùng tuần có goal cho sản phẩm, hoặc thuộc space đang làm sản phẩm (có việc của sản phẩm) — chưa có goal thì
 * goal = "" để người có quyền thêm ngay tại chỗ (owner 2026-11-03). Sprint thiếu ngày không tính. canEdit do action điền.
 */
async function findSprintGoals(access: CalendarAccess, productId: string, week: WeekWindow): Promise<ProductWeekSprintGoal[]> {
  const rows = await db.sprint.findMany({
    where: {
      startDate: { lt: week.dayTo },
      endDate: { gte: week.dayFrom },
      space: calendarSpaceWhere(access),
      OR: [{ productGoals: { some: { productId } } }, { space: { workItems: { some: productItemWhere(productId) } } }],
    },
    select: {
      id: true,
      name: true,
      status: true,
      startDate: true,
      endDate: true,
      spaceId: true,
      space: { select: { name: true } },
      productGoals: { where: { productId }, select: { goal: true } },
    },
    orderBy: [{ startDate: "asc" }, { name: "asc" }],
    take: 20,
  });
  return rows.flatMap((sprint) =>
    sprint.startDate && sprint.endDate
      ? [{
          sprintId: sprint.id,
          sprintName: sprint.name,
          spaceId: sprint.spaceId,
          spaceName: sprint.space.name,
          status: sprint.status,
          startDate: dateOnly(sprint.startDate),
          endDate: dateOnly(sprint.endDate),
          goal: sprint.productGoals[0]?.goal ?? "",
          canEdit: false,
        }]
      : [],
  );
}

/** Việc + khối lịch của 1 sản phẩm / mọi sản phẩm trong tuần `week` (người xem = access.actorId). */
async function loadProductContent(access: CalendarAccess, scope: ProductScope, week: WeekWindow, today: Ymd): Promise<ProductWeekContent> {
  const itemWhere = baseItemWhere(access, scopeItemWhere(scope), week);
  const cap = scope.kind === "all" ? ALL_TASK_CAP : TASK_CAP;
  const [blockRows, doneItems] = await Promise.all([findProductBlocks(itemWhere, scope, week), doneItemIds(itemWhere, week, cap)]);
  // Khối gắn subtask luôn mang workItemId = việc cha → việc cha cũng tính "đã xếp lịch" (như Công việc tuần).
  const signals: Signals = {
    scheduledItems: new Set(blockRows.flatMap((row) => (row.workItemId ? [row.workItemId] : []))),
    scheduledSubtasks: new Set(blockRows.flatMap((row) => (row.subtaskId ? [row.subtaskId] : []))),
    doneItems,
  };
  const [items, subtasks, shownRows, sprintGoals] = await Promise.all([
    findItems(itemWhere, week, signals, cap),
    findSubtasks(itemWhere, week, signals, cap),
    visibleBlocks(blockRows, access),
    scope.kind === "all" ? [] : findSprintGoals(access, scope.productId, week),
  ]);
  const known = { itemIds: new Set(items.map((row) => row.id)), subtaskIds: new Set(subtasks.map((row) => row.id)) };
  const blocks = shownRows.map((row) => toBlock(row, known));
  const ctx: BuildContext = { week, today, signals, minutes: minutesByTask(blocks) };
  const tasks = sortProductTasks(
    [...items.map((row) => toItemTask(row, ctx)), ...subtasks.map((row) => toSubtaskTask(row, ctx))].filter(
      (task) => task.reasons.length > 0,
    ),
  );
  return {
    people: collectPeople([...tasks.map((task) => task.assignee), ...shownRows.map((row) => row.user)]),
    tasks,
    blocks,
    summary: summarizeProductWeek(tasks, blocks),
    sprintGoals,
  };
}

const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });

/** Mọi sản phẩm (id, tên) — sắp tên (vi). */
async function listProducts(): Promise<{ id: string; name: string }[]> {
  const rows = await db.product.findMany({ select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  return [...rows].sort((a, b) => nameCollator.compare(a.name, b.name));
}

/**
 * Tuần `weekStart` (đã chuẩn hoá về T2) của sản phẩm `productId` — thiếu / không có → sản phẩm nhiều việc nhất tuần
 * (không ai có việc → sản phẩm đầu; chưa có sản phẩm nào → product null, danh sách rỗng). ALL_PRODUCTS → mọi sản phẩm
 * gộp (product = { id: ALL_PRODUCTS, name: "Tất cả sản phẩm" }, không goal sprint).
 */
export async function loadProductWeek(
  access: CalendarAccess,
  productId: string | null,
  weekStart: Ymd,
  today: Ymd,
): Promise<ProductWeekView> {
  const week = weekWindow(weekStart, today);
  const products = await listProducts();
  if (productId === ALL_PRODUCTS && products.length > 0) {
    const content = await loadProductContent(access, { kind: "all" }, week, today);
    return { product: { id: ALL_PRODUCTS, name: ALL_PRODUCTS_LABEL }, products, weekStart, days: weekDays(weekStart), today, ...content };
  }
  const valid = productId !== null && products.some((product) => product.id === productId);
  const counts = valid || products.length === 0 ? new Map<string, number>() : await weekItemCountsByProduct(access, week);
  const product = pickProduct(products, productId, counts);
  const content = product ? await loadProductContent(access, { kind: "product", productId: product.id }, week, today) : EMPTY_CONTENT;
  return { product, products, weekStart, days: weekDays(weekStart), today, ...content };
}
