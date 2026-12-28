import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Ymd } from "@/lib/calendar-time";
import { visibleWorkItemIds, type SecuredWorkItem } from "@/lib/time-block-access";
import { snapshotKey } from "@/lib/work-week/progress";

// Giờ đã làm THEO NGÀY của việc (đường "giờ đã làm cộng dồn" của tab Tuần làm việc) — cùng luật với
// src/lib/time-block-task-minutes.ts (panel "Việc cần làm"): mỗi việc cộng khối trong space của chính nó (subtask: space
// của việc cha), mọi người, chỉ khối người xem thấy được; work item gồm cả khối gắn subtask của nó. 1 truy vấn GROUP BY.

interface DayGroupRow {
  workItemId: string | null;
  workItemLevel: string | null;
  subtaskId: string | null;
  subtaskParentId: string | null;
  subtaskParentLevel: string | null;
  /** Ngày VN của khối; null = trước tuần. */
  day: string | null;
  spentSeconds: number;
}

export interface DailySpent {
  beforeSeconds: number;
  days: Map<Ymd, number>;
}

function linkedItems(row: DayGroupRow): SecuredWorkItem[] {
  const items: SecuredWorkItem[] = row.workItemId ? [{ id: row.workItemId, securityLevelId: row.workItemLevel }] : [];
  return row.subtaskParentId && row.subtaskParentId !== row.workItemId
    ? [...items, { id: row.subtaskParentId, securityLevelId: row.subtaskParentLevel }]
    : items;
}

/**
 * snapshotKey ("w:" / "s:") → giây đã làm trước tuần + từng ngày trong tuần, tính tới `now` (khối chưa diễn ra = 0).
 * `weekFrom` / `weekTo` = [T2 00:00, T2 tuần sau 00:00) giờ VN.
 */
export async function findDailySpent(
  viewerId: string,
  ids: { itemIds: readonly string[]; subtaskIds: readonly string[] },
  range: { from: Date; to: Date },
  now: Date,
): Promise<Map<string, DailySpent>> {
  const itemIds = [...new Set(ids.itemIds)];
  const subtaskIds = [...new Set(ids.subtaskIds)];
  const conditions = [
    itemIds.length > 0 ? Prisma.sql`tb."workItemId" IN (${Prisma.join(itemIds)})` : null,
    subtaskIds.length > 0 ? Prisma.sql`tb."subtaskId" IN (${Prisma.join(subtaskIds)})` : null,
  ].filter((condition): condition is Prisma.Sql => condition !== null);
  const out = new Map<string, DailySpent>();
  if (conditions.length === 0) return out;
  const rows = await db.$queryRaw<DayGroupRow[]>`
    SELECT
      tb."workItemId" AS "workItemId",
      w."securityLevelId" AS "workItemLevel",
      tb."subtaskId" AS "subtaskId",
      s."workItemId" AS "subtaskParentId",
      pw."securityLevelId" AS "subtaskParentLevel",
      CASE WHEN tb."startAt" < ${range.from}::timestamptz THEN NULL
           ELSE to_char((tb."startAt" AT TIME ZONE 'UTC') + INTERVAL '7 hours', 'YYYY-MM-DD') END AS "day",
      COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (LEAST(tb."endAt", ${now}::timestamptz) - tb."startAt")))), 0)::float8 AS "spentSeconds"
    FROM "time_block" tb
    LEFT JOIN "work_item" w ON w."id" = tb."workItemId"
    LEFT JOIN "subtask" s ON s."id" = tb."subtaskId"
    LEFT JOIN "work_item" pw ON pw."id" = s."workItemId"
    WHERE tb."spaceId" = COALESCE(pw."spaceId", w."spaceId")
      AND tb."startAt" < ${range.to}::timestamptz
      AND tb."startAt" < ${now}::timestamptz
      AND (${Prisma.join(conditions, " OR ")})
    GROUP BY 1, 2, 3, 4, 5, 6`;
  const visible = await visibleWorkItemIds(rows.flatMap(linkedItems), viewerId);
  const wantedItems = new Set(itemIds);
  const wantedSubtasks = new Set(subtaskIds);
  const add = (key: string, day: string | null, seconds: number) => {
    const current = out.get(key) ?? { beforeSeconds: 0, days: new Map<Ymd, number>() };
    if (day === null) current.beforeSeconds += seconds;
    else current.days.set(day, (current.days.get(day) ?? 0) + seconds);
    out.set(key, current);
  };
  for (const row of rows) {
    if (!linkedItems(row).every((item) => visible.has(item.id))) continue;
    const seconds = Number(row.spentSeconds);
    if (!(seconds > 0)) continue;
    if (row.workItemId && wantedItems.has(row.workItemId)) add(snapshotKey("item", row.workItemId), row.day, seconds);
    if (row.subtaskId && wantedSubtasks.has(row.subtaskId)) add(snapshotKey("subtask", row.subtaskId), row.day, seconds);
  }
  return out;
}

/**
 * Phút đã qua (tới `now`) của khối trên lịch của từng người trong ngày [from, to) — tổng cho danh sách báo cáo ngày. Không tính khối gắn
 * việc Riêng tư (hoặc subtask của việc Riêng tư) mà `viewerId` không phải người tạo (OGS-175 — SQL thô không qua bộ lọc của `db`), khối gắn
 * việc đã xoá mềm (OGS-374).
 */
export async function findDayMinutesByUser(
  userIds: readonly string[],
  range: { from: Date; to: Date },
  now: Date,
  viewerId: string,
): Promise<Map<string, number>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRaw<{ userId: string; seconds: number }[]>`
    SELECT tb."userId" AS "userId",
           COALESCE(SUM(GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (LEAST(tb."endAt", ${now}::timestamptz) - tb."startAt")) / 60) * 60)), 0)::float8 AS "seconds"
    FROM "time_block" tb
    LEFT JOIN "work_item" w ON w."id" = tb."workItemId"
    LEFT JOIN "subtask" s ON s."id" = tb."subtaskId"
    LEFT JOIN "work_item" sw ON sw."id" = s."workItemId"
    WHERE tb."userId" IN (${Prisma.join(ids)})
      AND tb."startAt" >= ${range.from}::timestamptz AND tb."startAt" < ${range.to}::timestamptz
      AND NOT (COALESCE(w."is_private", false) AND w."reporterId" IS DISTINCT FROM ${viewerId})
      AND NOT (COALESCE(sw."is_private", false) AND sw."reporterId" IS DISTINCT FROM ${viewerId})
      AND w."deleted_at" IS NULL AND sw."deleted_at" IS NULL
    GROUP BY tb."userId"`;
  return new Map(rows.map((row) => [row.userId, Math.round(Number(row.seconds) / 60)]));
}
