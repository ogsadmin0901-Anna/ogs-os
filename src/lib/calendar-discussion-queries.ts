import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import {
  assertUsableItem,
  canManageUser,
  viewablePeopleWhere,
  type CalendarAccess,
} from "@/lib/time-block-access";
import { SPACE_KEY, itemKey } from "@/lib/time-block-queries";
import {
  blockCommentAccess,
  type BlockCommentAccess,
  type DiscussionComment,
  type DiscussionWork,
} from "@/lib/calendar-discussion";
import type { CalendarTaskRef } from "@/lib/time-block-types";

// Truy vấn + quyền cho phần Mô tả / Bình luận của popup Calendar. File THƯỜNG (không "use server") — chỉ server action
// src/actions/time-block-comments.ts gọi, SAU requireCalendarAccess. Luật (src/lib/calendar-discussion.ts):
//  - Thấy sự kiện: như Calendar — người trong sự kiện, Admin, người xếp lịch hộ, hoặc xem được lịch của chủ / người
//    tham gia (cùng ≥ 1 space). Sự kiện gắn việc → còn phải xem được việc (space + security level), nếu không = "Bận".
//  - Bình luận sự kiện (không gắn việc): chặt hơn — chỉ người trong sự kiện / thành viên space của sự kiện / Admin /
//    người xếp lịch hộ (blockCommentAccess).

export const BLOCK_NOT_FOUND = "Sự kiện không tồn tại hoặc bạn không có quyền xem";
const TASK_NOT_FOUND = "Không tìm thấy công việc này (hoặc bạn không có quyền xem)";

const DISCUSSION_BLOCK_SELECT = {
  id: true,
  title: true,
  notes: true,
  startAt: true,
  spaceId: true,
  userId: true,
  createdById: true,
  workItemId: true,
  subtaskId: true,
  attendees: { select: { userId: true } },
} satisfies Prisma.TimeBlockSelect;

export type DiscussionBlockRow = Prisma.TimeBlockGetPayload<{ select: typeof DISCUSSION_BLOCK_SELECT }>;

const attendeeIdsOf = (row: DiscussionBlockRow) => row.attendees.map((attendee) => attendee.userId);

function isParticipant(access: CalendarAccess, row: DiscussionBlockRow): boolean {
  const me = access.actorId;
  return row.userId === me || row.createdById === me || attendeeIdsOf(row).includes(me);
}

/** Người xem thấy sự kiện này trên Calendar (chưa xét việc gắn kèm — xem loadDiscussionWork). Không → BLOCK_NOT_FOUND. */
export async function loadViewableBlock(access: CalendarAccess, blockId: string): Promise<DiscussionBlockRow> {
  const row = await db.timeBlock.findUnique({ where: { id: blockId }, select: DISCUSSION_BLOCK_SELECT });
  if (!row) throw new ActionError(BLOCK_NOT_FOUND);
  if (access.isAdmin || isParticipant(access, row) || canManageUser(access, row.userId)) return row;
  // Sự kiện hiện trên lịch của chủ lịch + từng người tham gia → xem được lịch của 1 trong số họ là thấy sự kiện.
  const people = [row.userId, ...attendeeIdsOf(row)];
  const visible = await db.user.count({ where: { AND: [{ id: { in: people } }, viewablePeopleWhere(access)] } });
  if (visible === 0) throw new ActionError(BLOCK_NOT_FOUND);
  return row;
}

/** Quyền bình luận trên chính sự kiện (sự kiện không gắn việc). */
export async function blockAccessFor(access: CalendarAccess, row: DiscussionBlockRow): Promise<BlockCommentAccess> {
  let inBlockSpace = false;
  if (row.spaceId && !access.isAdmin) {
    const member = await db.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId: row.spaceId, userId: access.actorId } },
      select: { id: true },
    });
    inBlockSpace = member !== null;
  }
  return blockCommentAccess({
    actorId: access.actorId,
    isAdmin: access.isAdmin,
    ownerId: row.userId,
    createdById: row.createdById,
    attendeeIds: attendeeIdsOf(row),
    managesOwner: row.userId !== access.actorId && canManageUser(access, row.userId),
    inBlockSpace,
  });
}

/** Việc gắn với khối: subtask ưu tiên, không thì work item; null = sự kiện riêng. */
export function blockWorkRef(row: Pick<DiscussionBlockRow, "subtaskId" | "workItemId">): CalendarTaskRef | null {
  if (row.subtaskId) return { kind: "subtask", id: row.subtaskId };
  return row.workItemId ? { kind: "item", id: row.workItemId } : null;
}

const WORK_SELECT = {
  id: true,
  title: true,
  description: true,
  taskNumber: true,
  spaceId: true,
  securityLevelId: true,
  space: SPACE_KEY,
} satisfies Prisma.WorkItemSelect;

type WorkRow = Prisma.WorkItemGetPayload<{ select: typeof WORK_SELECT }>;

const toWork = (row: WorkRow): DiscussionWork => ({
  kind: "item",
  id: row.id,
  key: itemKey(row),
  title: row.title,
  description: row.description,
});

/** Mô tả của việc (subtask: kèm việc cha) — người xem phải dùng được việc (space truy cập được + security level). */
export async function loadDiscussionWork(
  access: CalendarAccess,
  ref: CalendarTaskRef,
): Promise<{ work: DiscussionWork; parent: DiscussionWork | null }> {
  if (ref.kind === "item") {
    const item = await db.workItem.findUnique({ where: { id: ref.id }, select: WORK_SELECT });
    return { work: toWork(await assertUsableItem(access, item, TASK_NOT_FOUND)), parent: null };
  }
  const subtask = await db.subtask.findUnique({
    where: { id: ref.id },
    select: { id: true, title: true, description: true, taskNumber: true, workItem: { select: WORK_SELECT } },
  });
  if (!subtask) throw new ActionError(TASK_NOT_FOUND);
  const parent = await assertUsableItem(access, subtask.workItem, TASK_NOT_FOUND);
  return {
    work: {
      kind: "subtask",
      id: subtask.id,
      key: itemKey({ taskNumber: subtask.taskNumber, space: parent.space }),
      title: subtask.title,
      description: subtask.description,
    },
    parent: toWork(parent),
  };
}

// ==================== Bình luận sự kiện ====================

/** Đủ cho 1 popup; sự kiện hiếm khi có nhiều bình luận. */
export const BLOCK_COMMENTS_CAP = 200;

const BLOCK_COMMENT_SELECT = {
  id: true,
  body: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true, avatarUrl: true } },
} satisfies Prisma.TimeBlockCommentSelect;

type BlockCommentRow = Prisma.TimeBlockCommentGetPayload<{ select: typeof BLOCK_COMMENT_SELECT }>;

export const toBlockComment = (row: BlockCommentRow): DiscussionComment => ({
  id: row.id,
  format: "text",
  body: row.body,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  author: row.author,
});

export async function listBlockComments(blockId: string): Promise<DiscussionComment[]> {
  const rows = await db.timeBlockComment.findMany({
    where: { blockId },
    select: BLOCK_COMMENT_SELECT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: BLOCK_COMMENTS_CAP,
  });
  return rows.map(toBlockComment);
}

export async function createBlockComment(blockId: string, authorId: string, body: string): Promise<DiscussionComment> {
  // createdAt = updatedAt đúng bằng nhau lúc tạo → "đã sửa" chỉ khi updatedAt > createdAt (formatCommentTime).
  const now = new Date();
  const row = await db.timeBlockComment.create({
    data: { blockId, authorId, body, createdAt: now, updatedAt: now },
    select: BLOCK_COMMENT_SELECT,
  });
  return toBlockComment(row);
}

export async function updateBlockComment(id: string, body: string): Promise<DiscussionComment> {
  const row = await db.timeBlockComment.update({ where: { id }, data: { body }, select: BLOCK_COMMENT_SELECT });
  return toBlockComment(row);
}

export async function findBlockComment(id: string): Promise<{ id: string; blockId: string; authorId: string } | null> {
  return db.timeBlockComment.findUnique({ where: { id }, select: { id: true, blockId: true, authorId: true } });
}
