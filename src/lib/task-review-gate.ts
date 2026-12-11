import "server-only";
import { db } from "@/lib/db";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { getAgentUserIds } from "@/lib/system-users-server";
import { taskReviewLockError } from "@/lib/task-review-model";

// Khoá máy chủ của luồng Gửi duyệt (OGS-153, lib/task-review-model.ts): việc có Người duyệt (task người, không phải HR & FIN) đang
// Chờ duyệt → Xong chỉ Người duyệt / Admin hệ thống. Gọi ở MỌI lối đổi trạng thái của việc: updateWorkItem (form, Board, panel, Calendar,
// API agent / MCP, tự Xong theo checklist), bulkUpdateStatusAction (đổi hàng loạt), đồng bộ trạng thái từ Bug.

export interface TaskReviewLockTarget {
  spaceId: string | null;
  /** Trạng thái / người làm / Người duyệt ĐANG CÓ trong DB (trước bản sửa). */
  fromStatus: string | null | undefined;
  assigneeId: string | null | undefined;
  reviewerId: string | null | undefined;
  toStatus: string;
  actor: AuthzSession;
}

async function spaceTypeOf(spaceId: string | null): Promise<string | null> {
  if (!spaceId) return null;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { type: true } });
  return space?.type ?? null;
}

/** Lỗi khoá duyệt hoặc null. Chỉ đọc DB khi đúng bước Chờ duyệt → Xong của việc có Người duyệt. */
export async function taskReviewLockErrorOf(target: TaskReviewLockTarget): Promise<string | null> {
  if (target.fromStatus !== "IN_REVIEW" || target.toStatus !== "DONE" || !target.reviewerId) return null;
  const [spaceType, agentIds] = await Promise.all([spaceTypeOf(target.spaceId), getAgentUserIds()]);
  return taskReviewLockError({
    fromStatus: target.fromStatus,
    toStatus: target.toStatus,
    reviewerId: target.reviewerId,
    assigneeIsAgent: !!target.assigneeId && agentIds.has(target.assigneeId),
    spaceType,
    actorId: target.actor.user.id,
    actorIsAdmin: isSystemAdmin(target.actor),
    actorIsAgent: agentIds.has(target.actor.user.id),
  });
}
