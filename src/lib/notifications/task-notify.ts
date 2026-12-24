import "server-only";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/notify";
import {
  assignNotice,
  assignRecipient,
  reviewNotice,
  reviewRecipient,
  TASK_ASSIGNED_TYPE,
  TASK_REVIEW_REQUEST_TYPE,
} from "@/lib/notifications/notification-model";
import { workerItemLink } from "@/lib/my-work-item/my-work-item-link-server";

// Thông báo mặc định của việc (OGS-180), chạy SAU khi đã lưu, ở MỌI space (không cần luật của space):
//  - giao việc: tạo việc có người làm / đổi người làm → người làm mới (tự giao cho mình thì không);
//  - đến lượt duyệt: việc vào Chờ duyệt (hoặc đổi người duyệt khi đang Chờ duyệt) → người duyệt.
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
  /** Trạng thái + người duyệt trước / sau khi lưu (tạo việc: prevStatus = null). */
  review?: { prevStatus: string | null; nextStatus: string; prevReviewerId: string | null; nextReviewerId: string | null };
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

/** Gửi thông báo giao việc / đến lượt duyệt cho 1 lần lưu việc. Trả người mà sự kiện nhắm tới. */
export async function notifyTaskChange(change: TaskNotifyChange): Promise<string[]> {
  const actorId = change.actor.id;
  const assignee = change.assign ? assignRecipient({ actorId, ...change.assign }) : null;
  const reviewer = change.review ? reviewRecipient({ actorId, ...change.review }) : null;
  const targets = [...new Set([assignee, reviewer].filter((id): id is string => !!id))];
  if (targets.length === 0) return [];
  try {
    const humans = await humanIds(targets);
    const actorName = change.actor.name?.trim() || "Ai đó";
    const workItemId = change.workItemId ?? change.item.id;
    const link = change.link === undefined ? await workerItemLink(change.item.spaceId, workItemId) : change.link;
    if (assignee && humans.has(assignee)) {
      await createNotification({ userId: assignee, type: TASK_ASSIGNED_TYPE, group: "assign", ...assignNotice(actorName, change.item.title), link, workItemId });
    }
    if (reviewer && humans.has(reviewer)) {
      await createNotification({ userId: reviewer, type: TASK_REVIEW_REQUEST_TYPE, group: "approve", ...reviewNotice(actorName, change.item.title), link, workItemId });
    }
  } catch (err) {
    console.error("[task-notify]", change.item.id, err);
  }
  return targets;
}
