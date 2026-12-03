import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { secondsToMinutes } from "@/lib/calendar-task-metrics";
import { visibleWorkItemIds, type CalendarAccess, type SecuredWorkItem } from "@/lib/time-block-access";
import type { CalendarChecklistCount, CalendarMinutes } from "@/lib/time-block-types";

// "Đã làm" / "Sắp tới" của work item + subtask, tính từ khối thời gian của space (mọi tuần, mọi người) —
// 1 truy vấn GROUP BY (không N+1) + tối đa 1 truy vấn security level. File THƯỜNG — chỉ server gọi, SAU
// requireCalendarAccess (Calendar) / requireAuth + lọc việc xem được (My Tasks). Khối gắn việc người xem không được
// thấy ("Bận" trên lịch) KHÔNG được cộng: không lộ thời gian của việc bị giới hạn. Khối gắn subtask mang
// workItemId = việc cha → tổng của work item gồm cả subtask.

interface MinuteGroupRow {
  workItemId: string | null;
  workItemLevel: string | null;
  subtaskId: string | null;
  subtaskParentId: string | null;
  subtaskParentLevel: string | null;
  spentSeconds: number;
  totalSeconds: number;
}

export interface TaskMinutes {
  /** work item id → mọi khối của nó (gồm khối gắn subtask). */
  items: Map<string, CalendarMinutes>;
  /** work item id → phần đến từ khối gắn subtask (đã nằm trong `items`). */
  itemSubtasks: Map<string, CalendarMinutes>;
  /** subtask id → khối của subtask. */
  subtasks: Map<string, CalendarMinutes>;
}

export const NO_MINUTES: CalendarMinutes = { spentMinutes: 0, upcomingMinutes: 0 };

/** Cộng dồn GIÂY theo khoá rồi mới đổi ra phút → không mất phút lẻ giữa các nhóm. */
class SecondsTally {
  private readonly totals = new Map<string, { spent: number; total: number }>();

  add(key: string, row: MinuteGroupRow) {
    const current = this.totals.get(key) ?? { spent: 0, total: 0 };
    this.totals.set(key, { spent: current.spent + row.spentSeconds, total: current.total + row.totalSeconds });
  }

  toMinutes(): Map<string, CalendarMinutes> {
    return new Map([...this.totals].map(([key, value]) => [key, secondsToMinutes(value.spent, value.total)]));
  }
}

/** Work item quyết định ai xem được nhóm khối: việc gắn + việc cha hiện tại của subtask (như blockLinkedItems). */
function linkedItems(row: MinuteGroupRow): SecuredWorkItem[] {
  const items: SecuredWorkItem[] = row.workItemId ? [{ id: row.workItemId, securityLevelId: row.workItemLevel }] : [];
  return row.subtaskParentId && row.subtaskParentId !== row.workItemId
    ? [...items, { id: row.subtaskParentId, securityLevelId: row.subtaskParentLevel }]
    : items;
}

/**
 * Khối nào được tính: `{ spaceId }` = khối thuộc space đang xem (Calendar) · `"task-space"` = khối thuộc space của
 * chính việc đó (subtask: space của việc cha) — cùng con số chi tiết việc trên Calendar của space ấy (My Tasks, nhiều space).
 */
type MinuteScope = { spaceId: string } | "task-space";

function scopeCondition(scope: MinuteScope): Prisma.Sql {
  return scope === "task-space"
    ? Prisma.sql`tb."spaceId" = COALESCE(pw."spaceId", w."spaceId")`
    : Prisma.sql`tb."spaceId" = ${scope.spaceId}`;
}

async function minuteGroups(scope: MinuteScope, itemIds: string[], subtaskIds: string[], now: Date): Promise<MinuteGroupRow[]> {
  const conditions = [
    itemIds.length > 0 ? Prisma.sql`tb."workItemId" IN (${Prisma.join(itemIds)})` : null,
    subtaskIds.length > 0 ? Prisma.sql`tb."subtaskId" IN (${Prisma.join(subtaskIds)})` : null,
  ].filter((condition): condition is Prisma.Sql => condition !== null);
  if (conditions.length === 0) return [];
  // Đã làm = phần [startAt, min(endAt, now)] (khối chưa bắt đầu = 0) · tổng = endAt − startAt.
  const rows = await db.$queryRaw<MinuteGroupRow[]>`
    SELECT
      tb."workItemId" AS "workItemId",
      w."securityLevelId" AS "workItemLevel",
      tb."subtaskId" AS "subtaskId",
      s."workItemId" AS "subtaskParentId",
      pw."securityLevelId" AS "subtaskParentLevel",
      COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (LEAST(tb."endAt", ${now}::timestamptz) - tb."startAt")))), 0)::float8 AS "spentSeconds",
      COALESCE(SUM(EXTRACT(EPOCH FROM (tb."endAt" - tb."startAt"))), 0)::float8 AS "totalSeconds"
    FROM "time_block" tb
    LEFT JOIN "work_item" w ON w."id" = tb."workItemId"
    LEFT JOIN "subtask" s ON s."id" = tb."subtaskId"
    LEFT JOIN "work_item" pw ON pw."id" = s."workItemId"
    WHERE ${scopeCondition(scope)} AND (${Prisma.join(conditions, " OR ")})
    GROUP BY tb."workItemId", w."securityLevelId", tb."subtaskId", s."workItemId", pw."securityLevelId"`;
  return rows.map((row) => ({ ...row, spentSeconds: Number(row.spentSeconds), totalSeconds: Number(row.totalSeconds) }));
}

export interface TaskMinuteIds {
  itemIds: readonly string[];
  subtaskIds: readonly string[];
}

/**
 * Phút đã làm / sắp tới cho các work item (`itemIds`) và subtask (`subtaskIds`) tại `now` trên Calendar (cá nhân, nhiều
 * space): mỗi việc cộng khối trong space của chính nó, chỉ khối người xem được thấy. Việc không có khối → không có trong Map.
 */
export async function findTaskMinutes(
  access: CalendarAccess,
  ids: TaskMinuteIds,
  now: Date = new Date(),
): Promise<TaskMinutes> {
  return tallyTaskMinutes("task-space", access.actorId, ids, now);
}

/**
 * Như findTaskMinutes cho việc thuộc NHIỀU space (My Tasks): mỗi việc chỉ cộng khối trong space của chính nó (subtask:
 * space của việc cha) → khớp số trên Calendar / chi tiết việc của space đó. `viewerId` = người xem (lọc security level).
 * Người gọi tự bảo đảm `ids` là việc người xem được thấy (readableWorkItemWhere).
 */
export async function findTaskMinutesAcrossSpaces(
  viewerId: string,
  ids: TaskMinuteIds,
  now: Date = new Date(),
): Promise<TaskMinutes> {
  return tallyTaskMinutes("task-space", viewerId, ids, now);
}

async function tallyTaskMinutes(scope: MinuteScope, viewerId: string, ids: TaskMinuteIds, now: Date): Promise<TaskMinutes> {
  const itemIds = [...new Set(ids.itemIds)];
  const subtaskIds = [...new Set(ids.subtaskIds)];
  const groups = await minuteGroups(scope, itemIds, subtaskIds, now);
  const visible = await visibleWorkItemIds(groups.flatMap(linkedItems), viewerId);
  const wantedItems = new Set(itemIds);
  const wantedSubtasks = new Set(subtaskIds);
  const items = new SecondsTally();
  const itemSubtasks = new SecondsTally();
  const subtasks = new SecondsTally();
  for (const row of groups) {
    if (!linkedItems(row).every((item) => visible.has(item.id))) continue;
    if (row.workItemId && wantedItems.has(row.workItemId)) {
      items.add(row.workItemId, row);
      if (row.subtaskId) itemSubtasks.add(row.workItemId, row);
    }
    if (row.subtaskId && wantedSubtasks.has(row.subtaskId)) subtasks.add(row.subtaskId, row);
  }
  return { items: items.toMinutes(), itemSubtasks: itemSubtasks.toMinutes(), subtasks: subtasks.toMinutes() };
}

/** Tổng phút đã xếp (đã làm + sắp tới). */
export const scheduledOf = (minutes: CalendarMinutes): number => minutes.spentMinutes + minutes.upcomingMinutes;

/** Checklist (= subtask) của các work item: đã xong / tổng — 1 truy vấn groupBy. */
export async function findChecklistCounts(workItemIds: readonly string[]): Promise<Map<string, CalendarChecklistCount>> {
  const ids = [...new Set(workItemIds)];
  if (ids.length === 0) return new Map();
  const rows = await db.subtask.groupBy({
    by: ["workItemId", "status"],
    where: { workItemId: { in: ids } },
    _count: { _all: true },
  });
  const counts = new Map<string, CalendarChecklistCount>();
  for (const row of rows) {
    const current = counts.get(row.workItemId) ?? { done: 0, total: 0 };
    const count = row._count._all;
    counts.set(row.workItemId, { done: current.done + (row.status === "DONE" ? count : 0), total: current.total + count });
  }
  return counts;
}
