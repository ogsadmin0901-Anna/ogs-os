import "server-only";
import { db } from "@/lib/db";
import { addDays, vnInstant, vnYmd, type Ymd } from "@/lib/calendar-time";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { visibleSubtaskWhere } from "@/lib/projects/plan-visibility";
import { itemKey, subtaskKey } from "@/lib/time-block-queries";
import { loadDaySnapshots, loadPreviousPercents } from "@/lib/work-week/snapshot";
import { parseSnapshotKey, snapshotKey } from "@/lib/work-week/progress";
import {
  autoWorkItemIds,
  maskAutoSummary,
  progressedEntries,
  summarizeBlocks,
  type DayBlock,
  type ProgressChange,
  type StoredAutoSummary,
} from "@/lib/work-week/report-rules";
import type { DailyAutoSummary } from "@/lib/work-week/types";

// Phần TỰ TỔNG HỢP của Daily Report (Calendar → Tuần làm việc). Server-only, gọi SAU requireAuth. Bản lưu (StoredAutoSummary)
// giữ id việc của từng mục → khi người khác đọc, mục gắn việc họ không xem được bị che (maskForViewer).

const DAY_BLOCK_CAP = 200;
const CHECKLIST_DONE_CAP = 100;
const KEY_SPACE = { select: { key: true } } as const;

export function dayRange(date: Ymd): { from: Date; to: Date } {
  return { from: vnInstant(date, 0), to: vnInstant(addDays(date, 1), 0) };
}

/** Khối thời gian trên lịch của người đó trong ngày (mã việc: subtask trước, không thì việc). */
async function dayBlocks(personId: string, date: Ymd): Promise<DayBlock[]> {
  const range = dayRange(date);
  const rows = await db.timeBlock.findMany({
    where: { userId: personId, startAt: { gte: range.from, lt: range.to } },
    select: {
      title: true,
      startAt: true,
      endAt: true,
      workItemId: true,
      workItem: { select: { taskNumber: true, space: KEY_SPACE } },
      subtask: { select: { taskNumber: true, workItemId: true, workItem: { select: { space: KEY_SPACE } } } },
    },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: DAY_BLOCK_CAP,
  });
  return rows.map((row) => ({
    title: row.title,
    startAt: row.startAt,
    endAt: row.endAt,
    taskKey: (row.subtask ? subtaskKey(row.subtask) : null) ?? (row.workItem ? itemKey(row.workItem) : null),
    workItemId: row.workItemId ?? row.subtask?.workItemId ?? null,
  }));
}

/** Việc (PIC = người đó) có snapshot trong ngày mà % khác snapshot trước đó. */
async function dayProgressed(personId: string, date: Ymd): Promise<StoredAutoSummary["progressed"]> {
  const snaps = await loadDaySnapshots(date);
  const parsed = snaps.flatMap((snap) => {
    const ref = parseSnapshotKey(snap.itemKey);
    return ref ? [{ ...ref, percent: snap.percent }] : [];
  });
  const itemIds = parsed.filter((p) => p.kind === "item").map((p) => p.id);
  const subtaskIds = parsed.filter((p) => p.kind === "subtask").map((p) => p.id);
  if (itemIds.length === 0 && subtaskIds.length === 0) return [];
  const [items, subtasks] = await Promise.all([
    itemIds.length
      ? db.workItem.findMany({
          where: { id: { in: itemIds }, assigneeId: personId },
          select: { id: true, title: true, taskNumber: true, createdAt: true, space: KEY_SPACE },
        })
      : [],
    subtaskIds.length
      ? db.subtask.findMany({
          where: { id: { in: subtaskIds }, assigneeId: personId },
          select: { id: true, title: true, taskNumber: true, createdAt: true, workItemId: true, workItem: { select: { space: KEY_SPACE } } },
        })
      : [],
  ]);
  const percentOf = new Map(snaps.map((snap) => [snap.itemKey, snap.percent]));
  const mine = [
    ...items.map((row) => ({ key: snapshotKey("item", row.id), code: itemKey(row) ?? "", title: row.title, createdAt: row.createdAt, workItemId: row.id })),
    ...subtasks.map((row) => ({ key: snapshotKey("subtask", row.id), code: subtaskKey(row) ?? "", title: row.title, createdAt: row.createdAt, workItemId: row.workItemId })),
  ];
  const previous = await loadPreviousPercents(mine.map((row) => row.key), date);
  const changes: ProgressChange[] = mine.map((row) => ({
    key: row.code,
    title: row.title,
    workItemId: row.workItemId,
    to: percentOf.get(row.key) ?? 0,
    previous: previous.get(row.key) ?? null,
    createdThatDay: vnYmd(row.createdAt) === date,
  }));
  return progressedEntries(changes);
}

/**
 * Checklist (subtask) xong trong ngày ≈ DONE và sửa lần cuối trong ngày (subtask không có lịch sử trạng thái): subtask
 * giao cho người đó, hoặc checklist của việc người đó là PIC.
 */
async function dayChecklistDone(personId: string, date: Ymd): Promise<StoredAutoSummary["checklistDone"]> {
  const range = dayRange(date);
  const rows = await db.subtask.findMany({
    where: {
      status: "DONE",
      updatedAt: { gte: range.from, lt: range.to },
      OR: [{ assigneeId: personId }, { workItem: { assigneeId: personId } }],
      // Checklist của việc PO đề xuất chưa duyệt không phải việc thật (lib/projects/plan-visibility.ts).
      AND: [visibleSubtaskWhere()],
    },
    select: { title: true, taskNumber: true, workItemId: true, workItem: { select: { space: KEY_SPACE } } },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: CHECKLIST_DONE_CAP,
  });
  return rows.map((row) => ({ key: subtaskKey(row) ?? "", title: row.title, workItemId: row.workItemId }));
}

/** Tổng hợp ngày `date` của `personId` tại `now` (bản lưu, chưa che). */
export async function buildDailyAuto(personId: string, date: Ymd, now: Date): Promise<StoredAutoSummary> {
  const [blocks, progressed, checklistDone] = await Promise.all([
    dayBlocks(personId, date),
    dayProgressed(personId, date),
    dayChecklistDone(personId, date),
  ]);
  return { ...summarizeBlocks(blocks, now), progressed, checklistDone };
}

/** Che mục gắn việc người xem không thấy được (space không vào được / security level). ADMIN vẫn theo security level. */
export async function maskForViewer(session: AuthzSession, auto: StoredAutoSummary): Promise<DailyAutoSummary> {
  const ids = autoWorkItemIds(auto);
  if (ids.length === 0) return maskAutoSummary(auto, null);
  const rows = await db.workItem.findMany({ where: { AND: [{ id: { in: ids } }, readableWorkItemWhere(session)] }, select: { id: true } });
  return maskAutoSummary(auto, new Set(rows.map((row) => row.id)));
}
