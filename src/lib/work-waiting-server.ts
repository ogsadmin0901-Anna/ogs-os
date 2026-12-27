import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { WORK_ITEM_NOT_FOUND } from "@/lib/work-item-access";
import {
  CLEARED_WAITING,
  WAITING_MSG,
  waitingHistory,
  waitingOfRow,
  waitingWriteData,
  type WaitingValue,
  type WorkWaiting,
} from "@/lib/work-waiting-model";

// OGS-311 — ghi trạng thái "Đang chờ" của việc (người gọi ĐÃ kiểm quyền sửa việc). Dùng chung cho server action
// (src/actions/work-item-waiting.ts) và form Tạo việc (src/actions/quick-create.ts). Luật: src/lib/work-waiting-model.ts.

const WAITING_SELECT = {
  waitingForUserId: true,
  waitingForName: true,
  waitingWhat: true,
  waitingFollowUpDate: true,
  waitingForUser: { select: { name: true } },
} as const;

/** Người trong OS được chọn (null = không chọn). Không thấy → lỗi, không lưu. */
export async function resolveWaitingUser(userId: string | null): Promise<{ id: string; name: string } | null> {
  if (!userId) return null;
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!user) throw new ActionError(WAITING_MSG.userNotFound);
  return user;
}

/** Chặn Epic (chưa làm cho Epic — spec mục 12). */
export async function assertWaitingAllowed(workItemId: string): Promise<void> {
  const row = await db.workItem.findUnique({ where: { id: workItemId }, select: { workItemType: { select: { name: true } } } });
  if (row?.workItemType?.name === EPIC_TYPE_NAME) throw new ActionError(WAITING_MSG.epicNotAllowed);
}

/**
 * Ghi trạng thái chờ (value = null → "Đã nhận": xoá cả 3 ô) + lịch sử việc (chỉ ô đã đổi). Không đụng updatedAt khác ngoài câu sửa.
 * Trả trạng thái chờ sau khi lưu (null = không chờ).
 */
export async function writeWorkItemWaiting(
  actorId: string,
  workItemId: string,
  value: WaitingValue | null,
  user: { id: string; name: string } | null,
  opts: { history?: boolean } = {},
): Promise<WorkWaiting | null> {
  const before = await db.workItem.findUnique({ where: { id: workItemId }, select: WAITING_SELECT });
  if (!before) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const data = value ? waitingWriteData(before, value, user) : CLEARED_WAITING;
  const after = await db.workItem.update({ where: { id: workItemId }, data, select: WAITING_SELECT });
  if (opts.history !== false) {
    const rows = waitingHistory(before, after);
    if (rows.length > 0) {
      await db.taskActivity
        .createMany({ data: rows.map((r) => ({ workItemId, userId: actorId, field: r.field, oldValue: r.oldValue, newValue: r.newValue })) })
        .catch((err: unknown) => console.error("[work-waiting] ghi lịch sử", err));
    }
  }
  return waitingOfRow(after);
}
