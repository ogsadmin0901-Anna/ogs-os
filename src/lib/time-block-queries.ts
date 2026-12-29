import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, DAY_MS, vnInstant, type Ymd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { isCalendarEventColor } from "@/lib/calendar-event-colors";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { taskPercent } from "@/lib/work-week/progress";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import {
  accessibleSpaceIds,
  calendarItemWhere,
  calendarTaskWhere,
  canEditBlock,
  visibleWorkItemIds,
  visibleWorkItemWhere,
  type CalendarAccess,
  type SecuredWorkItem,
} from "@/lib/time-block-access";
import type { CalendarDeadline, CalendarEpicRef, CalendarRangeData, TimeBlockItem, TimeBlockSubtask } from "@/lib/time-block-types";
import { effectiveBlockProduct } from "@/lib/time-block-product";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Truy vấn + chuẩn hoá dữ liệu cho Calendar cá nhân (khối thời gian, hạn chót; việc để xếp lịch:
// src/lib/time-block-task-queries.ts). File THƯỜNG (không "use server") —
// chỉ server action (src/actions/time-blocks.ts) gọi, SAU khi đã kiểm quyền (requireCalendarAccess).
// Mọi danh sách đều lọc theo security level của người xem. Subtask không có security level riêng →
// quyền theo việc cha. Hạn chót + việc để xếp lịch chỉ gồm việc đã quyết định làm (IN_DELIVERY): đề xuất ở
// Discovery / Không làm (và subtask của chúng) không hiện trên Calendar; việc PO đề xuất chưa duyệt cũng không (plan-visibility.ts).

/** Block gắn công việc người xem không được thấy → chỉ hiện "Bận". */
export const BUSY_TITLE = "Bận";
/** Trần số dòng của 1 lần đọc lịch (≤ 42 ngày × nhiều người) — chặn payload / truy vấn quá lớn. */
const RANGE_BLOCK_CAP = 1500;
const RANGE_DEADLINE_CAP = 500;

export const PERSON = { select: { id: true, name: true } } as const;
/** Người kèm ảnh đại diện — chỉ nơi UI hiện avatar (người của khối, người được giao mục checklist). */
export const PERSON_AVATAR = { select: { id: true, name: true, avatarUrl: true } } as const;
export const ITEM_TYPE = { select: { name: true, icon: true, color: true } } as const;
export const SPACE_KEY = { select: { key: true } } as const;
/** Còn mở = chưa Xong, chưa Hủy (OGS-35, lib/work-item-status.ts). */
export const OPEN = OPEN_STATUS;
/** Sản phẩm (id + tên) — sự kiện / việc gắn sản phẩm (src/lib/time-block-product.ts). */
export const PRODUCT_REF = { select: { id: true, name: true } } as const;

/** Cha trực tiếp của việc — là Epic thì dùng để "Tô màu theo Epic" (backlog: Epic → Story / Task). */
const EPIC_PARENT = {
  select: { id: true, spaceId: true, title: true, securityLevelId: true, workItemType: { select: { name: true } } },
} as const;

/** Việc cha của subtask (mã "APP-12" + security level + epic của nó). */
export const PARENT_SELECT = {
  id: true,
  spaceId: true,
  title: true,
  taskNumber: true, taskCode: true,
  securityLevelId: true,
  space: SPACE_KEY,
  parent: EPIC_PARENT,
  // Cờ rủi ro + mô tả (EXC-1786) — icon cạnh tên việc cha ở panel "Việc cần làm" (chỉ Story / Task).
  atRisk: true,
  riskNote: true,
  workItemType: { select: { name: true } },
} satisfies Prisma.WorkItemSelect;

export const BLOCK_SELECT = {
  id: true,
  spaceId: true,
  title: true,
  notes: true,
  color: true,
  startAt: true,
  endAt: true,
  userId: true,
  createdById: true,
  workItemId: true,
  subtaskId: true,
  productId: true,
  meetUrl: true,
  googleEventId: true,
  googleOwnerId: true,
  isLiveShift: true,
  isMeeting: true,
  meetingStatus: true,
  product: PRODUCT_REF,
  user: PERSON_AVATAR,
  createdBy: PERSON,
  attendees: { select: { user: PERSON }, orderBy: [{ createdAt: "asc" }, { userId: "asc" }] },
  workItem: {
    select: {
      id: true,
      spaceId: true,
      title: true,
      status: true,
      taskNumber: true, taskCode: true,
      securityLevelId: true,
      space: SPACE_KEY,
      workItemType: ITEM_TYPE,
      // + sản phẩm (việc, không thì việc cha) → sản phẩm hiệu lực của khối gắn việc.
      parent: { select: { ...EPIC_PARENT.select, product: PRODUCT_REF } },
      product: PRODUCT_REF,
      progress: true,
      subtasks: { select: { status: true, progress: true, estimate: true } },
    },
  },
  subtask: { select: { id: true, title: true, status: true, taskNumber: true, progress: true, workItem: { select: PARENT_SELECT } } },
} satisfies Prisma.TimeBlockSelect;

export type BlockRow = Prisma.TimeBlockGetPayload<{ select: typeof BLOCK_SELECT }>;
type BlockLinks = Pick<BlockRow, "workItem" | "subtask">;

const DEADLINE_SELECT = {
  id: true,
  estimate: true,
  spaceId: true,
  title: true,
  status: true,
  taskNumber: true, taskCode: true,
  deadline: true,
  deadlineAt: true,
  securityLevelId: true,
  space: SPACE_KEY,
  workItemType: ITEM_TYPE,
  assignee: PERSON,
  parent: EPIC_PARENT,
  progress: true,
  subtasks: {
    select: { id: true, title: true, status: true, progress: true, taskNumber: true, estimate: true, assignee: PERSON },
    orderBy: { order: "asc" },
  },
} satisfies Prisma.WorkItemSelect;

const SUBTASK_DEADLINE_SELECT = {
  id: true,
  estimate: true,
  title: true,
  status: true,
  taskNumber: true,
  deadline: true,
  progress: true,
  assignee: PERSON,
  workItem: { select: PARENT_SELECT },
} satisfies Prisma.SubtaskSelect;

type ParentRow = Prisma.WorkItemGetPayload<{ select: typeof PARENT_SELECT }>;

/** Bỏ Epic (container). Giữ cả việc chưa có loại — NOT trên quan hệ nullable sẽ loại nhầm typeId NULL. */
export const NOT_EPIC: Prisma.WorkItemWhereInput = {
  OR: [{ typeId: null }, { workItemType: { name: { not: EPIC_TYPE_NAME } } }],
};

/** Mã hiện trên Calendar / Việc của tôi: TASK-#### (OGS-35); chưa có → null (OGS-331: không hiện khoá KEY-n — giao diện hiện tên việc). */
export function itemKey(item: { taskCode: string | null }): string | null {
  return item.taskCode || null;
}

/** Subtask không có TASK riêng → mã TASK của việc cha (OGS-331: đứng cạnh tên subtask = "TASK-<cha> › <tên>"); không có → null. */
export function subtaskKey(subtask: { workItem: { taskCode: string | null } }): string | null {
  return subtask.workItem.taskCode || null;
}

export const toParent = (item: ParentRow) => ({
  id: item.id, key: itemKey(item), title: item.title,
  atRisk: item.atRisk, riskNote: item.riskNote, typeName: item.workItemType?.name ?? null,
});

/** Cột @db.Date (UTC-midnight của ngày lịch VN) → "YYYY-MM-DD". */
export const dateOnly = (date: Date): Ymd => date.toISOString().slice(0, 10);

/** Lọc theo người: null = mọi người (không lọc) · 1 id → so bằng · nhiều id → IN. */
export function personFilter(ids: readonly string[] | null): string | { in: string[] } | undefined {
  if (ids === null) return undefined;
  return ids.length === 1 ? ids[0] : { in: [...ids] };
}

/**
 * Việc cha của subtask: thuộc space hiện trên Calendar (không gồm CRM; `spaceId` = chỉ 1 space), đã quyết định làm,
 * người xem được (security level).
 */
export function parentWhere(access: CalendarAccess, spaceId?: string | null): Prisma.WorkItemWhereInput {
  return { AND: [calendarItemWhere(access, spaceId), IN_DELIVERY, visibleWorkWhere(), visibleWorkItemWhere(access.actorId)] };
}

/**
 * Việc cha của subtask trên Lịch cá nhân — hạn chót và "Việc cần làm" (OGS-146): như parentWhere nhưng gồm việc của space CRM
 * (Clients), trừ Deal — calendarTaskWhere.
 */
export function taskParentWhere(access: CalendarAccess, spaceId?: string | null): Prisma.WorkItemWhereInput {
  return { AND: [calendarTaskWhere(access, spaceId), IN_DELIVERY, visibleWorkWhere(), visibleWorkItemWhere(access.actorId)] };
}

// ==================== Epic (màu) ====================

type EpicCandidate = SecuredWorkItem & { spaceId: string | null; title: string; workItemType: { name: string } | null };
type EpicHolder = { parent: EpicCandidate | null; workItemType: { name: string } | null } & EpicCandidate;

/** Epic của việc: việc là Epic → chính nó; cha là Epic → cha; không thì null. */
function epicOf(item: EpicHolder | null | undefined): EpicCandidate | null {
  if (!item) return null;
  if (item.workItemType?.name === EPIC_TYPE_NAME) return item;
  return item.parent?.workItemType?.name === EPIC_TYPE_NAME ? item.parent : null;
}

/**
 * Thứ tự tạo của các epic trong TỪNG space → chỉ số màu (epic thứ 1–11 của 1 space luôn khác màu, không đổi giữa các
 * tuần). Calendar cá nhân có việc của nhiều space → đánh số riêng mỗi space. Chỉ đọc id — vài chục dòng mỗi space.
 */
async function epicColorIndexes(epics: readonly EpicCandidate[]): Promise<Map<string, number>> {
  const spaceIds = [...new Set(epics.flatMap((epic) => (epic.spaceId ? [epic.spaceId] : [])))];
  if (spaceIds.length === 0) return new Map();
  const all = await db.workItem.findMany({
    where: { spaceId: { in: spaceIds }, workItemType: { name: EPIC_TYPE_NAME } },
    select: { id: true, spaceId: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const counters = new Map<string | null, number>();
  const indexes = new Map<string, number>();
  for (const epic of all) {
    const index = counters.get(epic.spaceId) ?? 0;
    indexes.set(epic.id, index);
    counters.set(epic.spaceId, index + 1);
  }
  return indexes;
}

/** Epic khác space (hiếm) → chỉ số theo băm id, vẫn ổn định. */
function fallbackColorIndex(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash;
}

function toEpicRef(epic: EpicCandidate | null, visible: Set<string>, indexes: Map<string, number>): CalendarEpicRef | null {
  if (!epic) return null;
  return {
    id: epic.id,
    title: visible.has(epic.id) ? epic.title : null,
    colorIndex: indexes.get(epic.id) ?? fallbackColorIndex(epic.id),
  };
}

// ==================== Block ====================

/**
 * Work item quyết định ai xem được block: việc gắn + việc cha của subtask (bình thường trùng nhau;
 * lệch nhau nếu subtask bị chuyển việc cha → phải xem được cả hai).
 */
export function blockLinkedItems(row: BlockLinks): SecuredWorkItem[] {
  const items: SecuredWorkItem[] = row.workItem ? [row.workItem] : [];
  const parent = row.subtask?.workItem;
  return parent && parent.id !== row.workItem?.id ? [...items, parent] : items;
}

const isBlockVisible = (row: BlockLinks, visible: Set<string>): boolean =>
  blockLinkedItems(row).every((item) => visible.has(item.id));

/** `userId` xem được nội dung block (không bị ẩn thành "Bận"). */
export async function canSeeBlock(row: BlockLinks, userId: string): Promise<boolean> {
  const items = blockLinkedItems(row);
  return items.length === 0 || isBlockVisible(row, await visibleWorkItemIds(items, userId));
}

function toBlockSubtask(subtask: NonNullable<BlockRow["subtask"]>): TimeBlockSubtask {
  return {
    id: subtask.id,
    key: subtaskKey(subtask),
    title: subtask.title,
    status: subtask.status,
    progress: taskPercent({ status: subtask.status, manual: subtask.progress }),
  };
}

/** Epic của block: theo việc gắn (khối subtask: workItem = việc cha). */
function blockEpic(row: BlockRow): EpicCandidate | null {
  return epicOf(row.workItem) ?? epicOf(row.subtask?.workItem ? { ...row.subtask.workItem, workItemType: null } : null);
}

function toBlockItem(
  row: BlockRow,
  access: CalendarAccess,
  visible: Set<string>,
  spaces: Set<string> | null,
  epicIndexes: Map<string, number>,
): TimeBlockItem {
  const item = row.workItem;
  // Sự kiện gắn việc ở space người xem không vào được (xem lịch người khác) → cũng chỉ hiện "Bận".
  // OGS-371: cuộc họp — người chủ trì / người được mời luôn thấy nội dung dù không ở space của cuộc họp (1 Meeting ID cho mọi người).
  const participant = row.isMeeting && (row.userId === access.actorId || row.attendees.some((a) => a.user.id === access.actorId));
  const outsideSpace = spaces !== null && row.spaceId !== null && !spaces.has(row.spaceId) && !participant;
  const hidden = outsideSpace || !isBlockVisible(row, visible);
  return {
    id: row.id,
    spaceId: row.spaceId,
    title: hidden ? BUSY_TITLE : row.title,
    notes: hidden ? null : row.notes,
    color: isCalendarEventColor(row.color) ? row.color : null,
    product: hidden ? null : effectiveBlockProduct(row),
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    user: row.user,
    createdBy: row.createdBy,
    attendees: row.attendees.map((attendee) => attendee.user),
    workItem:
      item && !hidden
        ? {
            id: item.id,
            spaceId: item.spaceId,
            key: itemKey(item),
            title: item.title,
            status: item.status,
            type: item.workItemType,
            epic: toEpicRef(blockEpic(row), visible, epicIndexes),
            progress: taskPercent({ status: item.status, manual: item.progress, subtasks: item.subtasks }),
          }
        : null,
    subtask: row.subtask && !hidden ? toBlockSubtask(row.subtask) : null,
    // Block "Bận" chỉ đọc: người xem không biết nội dung nên không được sửa / kéo / xoá. Cuộc họp: sửa ở chi tiết cuộc họp (OGS-371).
    canEdit: !hidden && !row.isMeeting && canEditBlock(access, row),
    meetUrl: hidden ? null : row.meetUrl,
    isLiveShift: row.isLiveShift,
    meeting: row.isMeeting ? { status: row.meetingStatus ?? "SCHEDULED" } : null,
  };
}

/** Dùng chung cho đọc lịch / tạo / sửa: ẩn nội dung block gắn việc mà người xem không được thấy. */
export async function shapeBlocks(rows: BlockRow[], access: CalendarAccess): Promise<TimeBlockItem[]> {
  // Epic chỉ để tô màu + chú thích: không thấy epic thì vẫn thấy khối (tên epic ẩn), không biến khối thành "Bận".
  const epics = rows.flatMap((row) => blockEpic(row) ?? []);
  const [visible, spaces, epicIndexes] = await Promise.all([
    visibleWorkItemIds([...rows.flatMap((row) => blockLinkedItems(row)), ...epics], access.actorId),
    rows.some((row) => row.spaceId !== null) ? accessibleSpaceIds(access) : Promise.resolve(null),
    epicColorIndexes(epics),
  ]);
  return rows.map((row) => toBlockItem(row, access, visible, spaces, epicIndexes));
}

export async function shapeBlock(row: BlockRow, access: CalendarAccess): Promise<TimeBlockItem> {
  const [item] = await shapeBlocks([row], access);
  return item;
}

/**
 * Sự kiện trên lịch của `personId` (là chủ, hoặc được mời tham gia) giao với các ngày [from, toExclusive) giờ VN
 * (startAt < 00:00 ngày `toExclusive` AND endAt > 00:00 ngày `from`). Block luôn nằm trọn 1 ngày → thêm cận dưới
 * startAt > from − 1 ngày để index [userId, startAt] không quét cả lịch sử. Gọi SAU khi đã kiểm quyền xem người đó.
 */
export async function findRangeBlocks(personId: string, from: Ymd, toExclusive: Ymd): Promise<BlockRow[]> {
  const start = vnInstant(from, 0);
  const end = vnInstant(toExclusive, 0);
  return db.timeBlock.findMany({
    where: {
      OR: [{ userId: personId }, { attendees: { some: { userId: personId } } }],
      startAt: { gt: new Date(start.getTime() - DAY_MS), lt: end },
      endAt: { gt: start },
    },
    select: BLOCK_SELECT,
    orderBy: [{ startAt: "asc" }, { endAt: "asc" }, { id: "asc" }],
    take: RANGE_BLOCK_CAP,
  });
}

// ==================== Hạn chót trong khoảng ngày ====================

/**
 * Việc (không gồm Epic) giao cho `personId` (PIC — không tính người tạo) + subtask giao cho người đó, ở mọi space hiện trên
 * Lịch cá nhân (gồm việc space CRM, trừ Deal — OGS-146), có hạn chót trong các ngày [from, toExclusive), gồm cả DONE (UI gạch ngang) — dòng
 * "Cả ngày" — lọc theo space / security level của NGƯỜI XEM. Cùng ngày: subtask trước, rồi work item.
 */
export async function findRangeDeadlines(
  access: CalendarAccess,
  personId: string,
  from: Ymd,
  toExclusive: Ymd,
): Promise<CalendarDeadline[]> {
  const deadline = { gte: vnDateFromYMD(from), lt: vnDateFromYMD(toExclusive) };
  const assigneeId = personId;
  const [items, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: {
        deadline,
        assigneeId,
        AND: [calendarTaskWhere(access), NOT_EPIC, IN_DELIVERY, visibleWorkWhere(), visibleWorkItemWhere(access.actorId)],
      },
      select: DEADLINE_SELECT,
      orderBy: [{ deadline: "asc" }, { backlogOrder: "asc" }, { id: "asc" }],
      take: RANGE_DEADLINE_CAP,
    }),
    db.subtask.findMany({
      where: { deadline, assigneeId, workItem: taskParentWhere(access) },
      select: SUBTASK_DEADLINE_SELECT,
      orderBy: [{ deadline: "asc" }, { workItem: { backlogOrder: "asc" } }, { order: "asc" }, { id: "asc" }],
      take: RANGE_DEADLINE_CAP,
    }),
  ]);
  const subtaskEpic = (row: (typeof subtasks)[number]) => epicOf({ ...row.workItem, workItemType: null });
  const epics = [...items.flatMap((row) => epicOf(row) ?? []), ...subtasks.flatMap((row) => subtaskEpic(row) ?? [])];
  const [visible, epicIndexes] = await Promise.all([
    visibleWorkItemIds([...items, ...subtasks.map((row) => row.workItem), ...epics], access.actorId),
    epicColorIndexes(epics),
  ]);
  const subtaskDeadlines = subtasks.flatMap((row): CalendarDeadline[] =>
    row.deadline && visible.has(row.workItem.id)
      ? [{
          id: row.id,
          key: subtaskKey(row),
          title: row.title,
          status: row.status,
          type: null,
          deadline: dateOnly(row.deadline),
          assignee: row.assignee,
          spaceId: row.workItem.spaceId,
          kind: "subtask",
          parent: toParent(row.workItem),
          epic: toEpicRef(subtaskEpic(row), visible, epicIndexes),
          progress: taskPercent({ status: row.status, manual: row.progress }),
          estimate: row.estimate,
        }]
      : [],
  );
  const itemDeadlines = items.flatMap((row): CalendarDeadline[] =>
    row.deadline && visible.has(row.id)
      ? [{
          id: row.id,
          key: itemKey(row),
          title: row.title,
          status: row.status,
          type: row.workItemType,
          deadline: dateOnly(row.deadline),
          deadlineTime: dueTimeOf(row.deadlineAt),
          assignee: row.assignee,
          spaceId: row.spaceId,
          kind: "item",
          epic: toEpicRef(epicOf(row), visible, epicIndexes),
          progress: taskPercent({ status: row.status, manual: row.progress, subtasks: row.subtasks }),
          estimate: row.estimate,
          subtasks: row.subtasks.map((sub) => ({
            id: sub.id,
            key: itemKey(row),
            title: sub.title,
            status: sub.status,
            estimate: sub.estimate,
            progress: taskPercent({ status: sub.status, manual: sub.progress }),
            assignee: sub.assignee,
          })),
        }]
      : [],
  );
  // Sort ổn định: giữ thứ tự backlog trong từng nhóm, subtask đứng trước work item cùng ngày.
  return [...subtaskDeadlines, ...itemDeadlines]
    .sort((a, b) => (a.deadline === b.deadline ? 0 : a.deadline < b.deadline ? -1 : 1))
    .slice(0, RANGE_DEADLINE_CAP);
}

// ==================== Lịch trong khoảng ngày ====================

/**
 * Lịch của `personId` trong các ngày [from, to] (Ymd giờ VN, tính cả 2 đầu): sự kiện (của người đó + được mời) và hạn chót
 * việc người đó được giao — đã lọc / ẩn "Bận" theo NGƯỜI XEM `access`. Dùng chung: server action getCalendarRange (Web) và
 * API app GET /api/mobile/v1/calendar (EXC-1467). Gọi SAU khi đã validate khoảng ngày + kiểm quyền xem `personId`.
 */
export async function loadCalendarRange(access: CalendarAccess, personId: string, from: Ymd, to: Ymd): Promise<CalendarRangeData> {
  const toExclusive = addDays(to, 1);
  const [blocks, deadlines] = await Promise.all([
    findRangeBlocks(personId, from, toExclusive).then((rows) => shapeBlocks(rows, access)),
    findRangeDeadlines(access, personId, from, toExclusive),
  ]);
  return { from, to, blocks, deadlines };
}
