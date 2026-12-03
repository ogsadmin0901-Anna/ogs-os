"use server";

import { after } from "next/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { vnYmd } from "@/lib/calendar-time";
import { createNotification } from "@/lib/notify";
import { parseInput } from "@/lib/validations/goal";
import { requireCalendarAccess, type CalendarAccess } from "@/lib/time-block-access";
import { addComment, deleteComment, getCommentThread } from "@/actions/comments";
import {
  addCalendarCommentSchema,
  blockCommentRecipients,
  canChangeComment,
  deleteCalendarCommentSchema,
  discussionSourceSchema,
  plainTextToCommentHtml,
  updateCalendarCommentSchema,
  type CalendarDiscussion,
  type DiscussionComment,
  type DiscussionSource,
  type DiscussionTarget,
  type DiscussionThread,
} from "@/lib/calendar-discussion";
import {
  BLOCK_NOT_FOUND,
  blockAccessFor,
  blockWorkRef,
  createBlockComment,
  findBlockComment,
  listBlockComments,
  loadDiscussionWork,
  loadViewableBlock,
  updateBlockComment,
  type DiscussionBlockRow,
} from "@/lib/calendar-discussion-queries";
import type { CalendarTaskRef } from "@/lib/time-block-types";

// Popup sự kiện / việc trên Calendar (cả tab "Theo sản phẩm"): phần Mô tả + Bình luận (owner 2026-10-28).
// Server action = endpoint POST public → mọi hàm tự validate (zod — src/lib/calendar-discussion.ts) + kiểm quyền:
//  - Sự kiện gắn việc → mô tả + bình luận của việc: đi qua src/actions/comments.ts (cùng quyền + thông báo như panel
//    work item: xem = thành viên space + security level; viết = "comment.create"; xoá = tác giả / "comment.delete" / ADMIN).
//  - Sự kiện riêng → ghi chú + TimeBlockComment (quyền: blockCommentAccess; thông báo người trong sự kiện).

const COMMENT_NOT_FOUND = "Bình luận không tồn tại hoặc đã bị xoá";
const LINKED_BLOCK = "Sự kiện này gắn công việc — hãy bình luận trên công việc đó";
const PREVIEW_MAX = 200;

const workParent = (ref: CalendarTaskRef) => (ref.kind === "item" ? { workItemId: ref.id } : { subtaskId: ref.id });

async function workThread(ref: CalendarTaskRef): Promise<DiscussionThread> {
  const thread = await getCommentThread(workParent(ref));
  return {
    target: ref,
    comments: thread.comments.map(
      (row): DiscussionComment => ({
        id: row.id,
        format: "html",
        body: row.content,
        createdAt: row.createdAt.toISOString(),
        updatedAt: null,
        author: { id: row.author.id, name: row.author.name, avatarUrl: row.author.avatarUrl ?? null },
      }),
    ),
    canComment: thread.canComment,
    canModerate: thread.canModerate,
    canEditOwn: false,
    viewerId: thread.viewerId,
  };
}

async function workDiscussion(access: CalendarAccess, ref: CalendarTaskRef): Promise<CalendarDiscussion> {
  const { work, parent } = await loadDiscussionWork(access, ref);
  const [thread, viewer] = await Promise.all([workThread(ref), authorOf(access.actorId)]);
  return { kind: "work", viewer, work, parent, thread };
}

async function eventDiscussion(access: CalendarAccess, row: DiscussionBlockRow): Promise<CalendarDiscussion> {
  const [rights, viewer] = await Promise.all([blockAccessFor(access, row), authorOf(access.actorId)]);
  if (!rights.canRead) return { kind: "event", viewer, notes: row.notes, thread: null };
  return {
    kind: "event",
    viewer,
    notes: row.notes,
    thread: {
      target: { kind: "block", id: row.id },
      comments: await listBlockComments(row.id),
      canComment: rights.canWrite,
      canModerate: rights.canModerate,
      canEditOwn: true,
      viewerId: access.actorId,
    },
  };
}

/** Mô tả + bình luận cho popup: theo khối (sự kiện) hoặc theo việc (popup chi tiết việc). */
export async function getCalendarDiscussion(input: DiscussionSource): Promise<CalendarDiscussion> {
  const source = parseInput(discussionSourceSchema, input);
  const access = await requireCalendarAccess();
  if ("task" in source) return workDiscussion(access, source.task);
  const row = await loadViewableBlock(access, source.blockId);
  const ref = blockWorkRef(row);
  if (!ref) return eventDiscussion(access, row);
  try {
    return await workDiscussion(access, ref);
  } catch (err) {
    // Việc gắn kèm người xem không dùng được (space / security level) → như "Bận": không lộ mô tả / bình luận.
    if (err instanceof ActionError) return { kind: "hidden", viewer: await authorOf(access.actorId) };
    throw err;
  }
}

/** Khối riêng (không gắn việc) mà người xem bình luận được. */
async function loadCommentableBlock(access: CalendarAccess, blockId: string) {
  const row = await loadViewableBlock(access, blockId);
  if (blockWorkRef(row)) throw new ActionError(LINKED_BLOCK);
  const rights = await blockAccessFor(access, row);
  if (!rights.canRead) throw new ActionError(BLOCK_NOT_FOUND);
  return { row, rights };
}

function notifyBlockComment(access: CalendarAccess, row: DiscussionBlockRow, body: string): void {
  const recipients = blockCommentRecipients(
    { ownerId: row.userId, createdById: row.createdById, attendeeIds: row.attendees.map((a) => a.userId) },
    access.actorId,
  );
  if (recipients.length === 0) return;
  after(async () => {
    try {
      await Promise.all(
        recipients.map((userId) =>
          createNotification({
            userId,
            type: "calendar_comment",
            title: `${access.actorName} bình luận sự kiện “${row.title}”`.slice(0, 255),
            message: body.slice(0, PREVIEW_MAX),
            link: `/calendar?date=${vnYmd(row.startAt)}`,
          }),
        ),
      );
    } catch (err) {
      console.error("[time-block-comments] gửi thông báo bình luận thất bại", err);
    }
  });
}

async function authorOf(userId: string): Promise<DiscussionComment["author"]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, avatarUrl: true } });
  if (!user) throw new ActionError("Không tìm thấy người dùng");
  return user;
}

/** Thêm bình luận: sự kiện riêng → TimeBlockComment; việc → bình luận work item / subtask (văn bản → HTML). */
export async function addCalendarComment(input: { target: DiscussionTarget; body: string }): Promise<DiscussionComment> {
  const { target, body } = parseInput(addCalendarCommentSchema, input);
  const access = await requireCalendarAccess();
  if (target.kind === "block") {
    const { row, rights } = await loadCommentableBlock(access, target.id);
    if (!rights.canWrite) throw new ActionError("Bạn không có quyền bình luận sự kiện này");
    const comment = await createBlockComment(row.id, access.actorId, body);
    notifyBlockComment(access, row, body);
    return comment;
  }
  const created = await addComment({ content: plainTextToCommentHtml(body), ...workParent({ kind: target.kind, id: target.id }) });
  return {
    id: created.id,
    format: "html",
    body: created.content,
    createdAt: created.createdAt.toISOString(),
    updatedAt: null,
    author: await authorOf(access.actorId),
  };
}

/** Sửa bình luận sự kiện của chính mình (bình luận việc sửa ở trang / panel việc — rich text). */
export async function updateCalendarComment(input: { id: string; body: string }): Promise<DiscussionComment> {
  const { id, body } = parseInput(updateCalendarCommentSchema, input);
  const access = await requireCalendarAccess();
  const comment = await findBlockComment(id);
  if (!comment) throw new ActionError(COMMENT_NOT_FOUND);
  const { rights } = await loadCommentableBlock(access, comment.blockId);
  if (!canChangeComment("edit", comment, { id: access.actorId, canModerate: rights.canModerate })) {
    throw new ActionError("Chỉ người viết được sửa bình luận này");
  }
  return updateBlockComment(comment.id, body);
}

/** Xoá bình luận: sự kiện → tác giả / chủ lịch / Admin; việc → luật của bình luận work item. */
export async function deleteCalendarComment(input: { target: DiscussionTarget; id: string }): Promise<{ id: string }> {
  const { target, id } = parseInput(deleteCalendarCommentSchema, input);
  if (target.kind !== "block") {
    await deleteComment(id);
    return { id };
  }
  const access = await requireCalendarAccess();
  const comment = await findBlockComment(id);
  if (!comment || comment.blockId !== target.id) throw new ActionError(COMMENT_NOT_FOUND);
  const { rights } = await loadCommentableBlock(access, comment.blockId);
  if (!canChangeComment("delete", comment, { id: access.actorId, canModerate: rights.canModerate })) {
    throw new ActionError("Chỉ người viết, chủ lịch hoặc Admin được xoá bình luận này");
  }
  await db.timeBlockComment.delete({ where: { id: comment.id } });
  return { id: comment.id };
}
