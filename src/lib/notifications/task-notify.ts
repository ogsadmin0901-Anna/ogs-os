import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import {
  assignNotice,
  assignRecipient,
  reviewNotice,
  TASK_ASSIGNED_TYPE,
  TASK_REVIEW_REQUEST_TYPE,
} from "@/lib/notifications/notification-model";
import {
  ceoQueueTakesItem,
  isReviewTurn,
  reviewTurnRecipients,
  type ReviewItemFacts,
  type ReviewStatusChange,
} from "@/lib/notifications/review-recipients-model";
import { ceoFlagsOf, ceoRecipientIds } from "@/lib/task-approval-server";
import { getAgentUserIds } from "@/lib/system-users-server";
import { workerItemLink } from "@/lib/my-work-item/my-work-item-link-server";

// Thông báo mặc định của việc (OGS-180), chạy SAU khi đã lưu, ở MỌI space (không cần luật của space):
//  - giao việc: tạo việc có người làm / đổi người làm → người làm mới (tự giao cho mình thì không);
//  - đến lượt duyệt: việc vào Chờ duyệt (tạo thẳng ở Chờ duyệt, đổi trạng thái) hoặc đổi người duyệt khi đang Chờ duyệt → người thấy việc
//    trong hàng "Chờ tôi duyệt" (OGS-301: Người duyệt; việc Tài chính / Nhân sự chờ thẳng CEO → mọi người có vai CEO). Luật:
//    review-recipients-model.ts.
// Cài đặt nhóm + quyền xem việc của người nhận kiểm ở createNotification. Bot không nhận. Lỗi chỉ ghi log (không chặn lưu việc).
// Trả danh sách người mà sự kiện nhắm tới (kể cả người đã tắt nhóm) → luật thông báo của space bỏ họ, không báo trùng cùng 1 lần giao.

export interface TaskNotifyItem {
  id: string;
  spaceId: string | null;
  title: string;
}

export interface TaskNotifyChange {
  actor: { id: string; name?: string | null };
  item: TaskNotifyItem;
  /** Người làm trước / sau khi lưu (tạo việc: prev = null). Không đổi người làm → bỏ trống. */
  assign?: { prevAssigneeId: string | null; nextAssigneeId: string | null };
  /** Trạng thái + người duyệt trước / sau khi lưu (tạo việc: prevStatus = null). Chỉ cho việc (work item), không cho việc con checklist. */
  review?: ReviewStatusChange;
  /**
   * Link mở khi bấm. Mặc định (không truyền): việc `workItemId` (thiếu → việc này) — Task không giao Agent AI → màn việc gọn của người làm
   * (OGS-242), loại khác → trang việc trong không gian. Việc con dạng checklist: truyền `workItemId` của việc cha.
   */
  link?: string | null;
  workItemId?: string;
}

async function humanIds(ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.user.findMany({ where: { id: { in: [...ids] }, role: { not: "SYSTEM" }, agentTokens: { none: {} } }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

const NO_FACTS: ReviewItemFacts = { assigneeId: null, assigneeIsAgent: false, spaceType: null, area: null, workspace: null };

/**
 * OGS-301: người nhận thông báo "đến lượt duyệt" của 1 lần lưu việc `workItemId` (đọc space / Không gian / người làm của việc đã lưu, ai là
 * CEO). Dùng ở notifyTaskChange và nút Trình (để không báo trùng).
 */
export async function reviewTurnTargets(actorId: string, workItemId: string, change: ReviewStatusChange): Promise<string[]> {
  if (!isReviewTurn(change)) return [];
  const [row, flags, agentIds] = await Promise.all([
    db.workItem.findUnique({
      where: { id: workItemId },
      select: { assigneeId: true, area: true, workspace: true, space: { select: { type: true } } },
    }),
    ceoFlagsOf([change.prevReviewerId, change.nextReviewerId]),
    getAgentUserIds(),
  ]);
  const item: ReviewItemFacts = row
    ? {
        assigneeId: row.assigneeId,
        assigneeIsAgent: !!row.assigneeId && agentIds.has(row.assigneeId),
        spaceType: row.space?.type ?? null,
        area: row.area,
        workspace: row.workspace,
      }
    : NO_FACTS;
  const ceoIds = ceoQueueTakesItem(item) ? await ceoRecipientIds() : [];
  return reviewTurnRecipients({
    actorId,
    change,
    item,
    prevReviewer: { id: change.prevReviewerId, isCeo: !!change.prevReviewerId && (flags.get(change.prevReviewerId) ?? false) },
    nextReviewer: { id: change.nextReviewerId, isCeo: !!change.nextReviewerId && (flags.get(change.nextReviewerId) ?? false) },
    ceoIds,
  });
}

/** Đọc người nhận lượt duyệt lỗi → vẫn báo ô Người duyệt như trước (không bỏ sót người duyệt đã chọn). */
function reviewerOnly(actorId: string, change: ReviewStatusChange): string[] {
  return reviewTurnRecipients({
    actorId,
    change,
    item: NO_FACTS,
    prevReviewer: { id: change.prevReviewerId, isCeo: false },
    nextReviewer: { id: change.nextReviewerId, isCeo: false },
    ceoIds: [],
  });
}

/** Gửi thông báo giao việc / đến lượt duyệt cho 1 lần lưu việc. Trả người mà sự kiện nhắm tới. */
export async function notifyTaskChange(change: TaskNotifyChange): Promise<string[]> {
  const actorId = change.actor.id;
  const assignee = change.assign ? assignRecipient({ actorId, ...change.assign }) : null;
  let reviewers: string[] = [];
  if (change.review) {
    const review = change.review;
    reviewers = await reviewTurnTargets(actorId, change.workItemId ?? change.item.id, review).catch((err: unknown) => {
      console.error("[task-notify] đọc người duyệt lỗi", change.item.id, err);
      return reviewerOnly(actorId, review);
    });
  }
  const targets = [...new Set([assignee, ...reviewers].filter((id): id is string => !!id))];
  if (targets.length === 0) return [];
  try {
    const humans = await humanIds(targets);
    const actorName = change.actor.name?.trim() || "Ai đó";
    const workItemId = change.workItemId ?? change.item.id;
    const link = change.link === undefined ? await workerItemLink(change.item.spaceId, workItemId) : change.link;
    if (assignee && humans.has(assignee)) {
      await createNotification({ userId: assignee, type: TASK_ASSIGNED_TYPE, group: "assign", ...assignNotice(actorName, change.item.title), link, workItemId });
    }
    for (const reviewer of reviewers) {
      if (!humans.has(reviewer)) continue;
      await createNotification({ userId: reviewer, type: TASK_REVIEW_REQUEST_TYPE, group: "approve", ...reviewNotice(actorName, change.item.title), link, workItemId });
    }
  } catch (err) {
    console.error("[task-notify]", change.item.id, err);
  }
  return targets;
}
