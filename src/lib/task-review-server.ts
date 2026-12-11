import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess, WORK_ITEM_NOT_FOUND, type AccessibleWorkItem } from "@/lib/authz";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { getAgentUserIds } from "@/lib/system-users-server";
import { createNotification } from "@/lib/notify";
import { parseInput } from "@/lib/validations/goal";
import {
  REVIEW_NOTICE,
  REVIEW_REASON_MAX,
  TASK_REVIEW_MSG,
  canDecideTaskReview,
  changeRequestCommentHtml,
  changeRequestReasonError,
  decisionStatus,
  usesTaskReview,
  type TaskReviewDecision,
} from "@/lib/task-review-model";

// Duyệt / Yêu cầu sửa của luồng Gửi duyệt (OGS-153) — phần kiểm + phần sau khi lưu. Bước lưu trạng thái nằm ở decideTaskReview
// (src/actions/work-items.ts) để dùng chung lõi updateWorkItem mà không đòi quyền sửa việc của space. Thông báo / bình luận: lib này.

export interface TaskDecisionInput {
  workItemId: string;
  decision: TaskReviewDecision;
  /** Bắt buộc khi decision = "changes". */
  reason?: string | null;
}

const decisionSchema = z.object(
  {
    workItemId: z.string("Mã không hợp lệ").min(1, "Mã không hợp lệ").max(40, "Mã không hợp lệ"),
    decision: z.enum(["approve", "changes"], "Thiếu quyết định"),
    reason: z.string().max(REVIEW_REASON_MAX + 200, TASK_REVIEW_MSG.reasonTooLong).nullish(),
  },
  "Thiếu quyết định",
);

export const REVIEW_ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  spaceId: true,
  assigneeId: true,
  managerId: true,
  reviewerId: true,
  taskCode: true,
  taskNumber: true,
  space: { select: { key: true, type: true } },
} as const;

type ReviewItemRow = {
  id: string;
  title: string;
  taskCode: string | null;
  taskNumber: number | null;
  space: { key: string; type: string } | null;
};

/** Mã việc hiển thị (KEY-12 / mã mới). */
export function reviewItemCode(row: ReviewItemRow): string {
  return row.taskCode ?? (row.space && row.taskNumber != null ? `${row.space.key}-${row.taskNumber}` : "");
}

export const reviewItemHref = (row: { id: string; spaceId: string | null }) => (row.spaceId ? `/spaces/${row.spaceId}/work-items/${row.id}` : null);

/** Lần gửi duyệt gần nhất (lịch sử trạng thái → Chờ duyệt): giờ + người gửi. */
export async function lastSubmission(workItemId: string): Promise<{ at: Date; userId: string } | null> {
  const row = await db.taskActivity.findFirst({
    where: { workItemId, field: "status", newValue: "IN_REVIEW" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, userId: true },
  });
  return row ? { at: row.createdAt, userId: row.userId } : null;
}

export interface PreparedTaskDecision {
  target: AccessibleWorkItem;
  decision: TaskReviewDecision;
  toStatus: "DONE" | "IN_PROGRESS";
  reason: string | null;
  row: ReviewItemRow & { spaceId: string | null; assigneeId: string | null };
}

/** Kiểm trước khi lưu: xem được việc, việc theo luồng Gửi duyệt, người bấm là Người duyệt / Admin, việc còn Chờ duyệt, có lý do. */
export async function prepareTaskDecision(session: AuthzSession, input: TaskDecisionInput): Promise<PreparedTaskDecision> {
  const { workItemId, decision, reason } = parseInput(decisionSchema, input);
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const [row, agentIds] = await Promise.all([
    db.workItem.findUnique({ where: { id: target.id }, select: REVIEW_ITEM_SELECT }),
    getAgentUserIds(),
  ]);
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const assigneeIsAgent = !!row.assigneeId && agentIds.has(row.assigneeId);
  if (!usesTaskReview({ reviewerId: row.reviewerId, assigneeIsAgent, spaceType: row.space?.type })) {
    throw new ActionError(TASK_REVIEW_MSG.notApplicable);
  }
  const allowed = canDecideTaskReview({
    reviewerId: row.reviewerId,
    viewerId: session.user.id,
    isAdmin: isSystemAdmin(session),
    viewerIsAgent: agentIds.has(session.user.id),
  });
  if (!allowed) throw new ActionError(TASK_REVIEW_MSG.decideDenied);
  if (row.status !== "IN_REVIEW") throw new ActionError(TASK_REVIEW_MSG.stale);
  let cleanReason: string | null = null;
  if (decision === "changes") {
    const error = changeRequestReasonError(reason);
    if (error) throw new ActionError(error);
    cleanReason = (reason ?? "").trim();
  }
  return { target, decision, toStatus: decisionStatus(decision), reason: cleanReason, row };
}

/** Sau khi lưu trạng thái: bình luận lý do (Yêu cầu sửa) + báo người làm và người đã gửi duyệt. Lỗi thông báo chỉ ghi log. */
export async function finishTaskDecision(session: AuthzSession, prepared: PreparedTaskDecision): Promise<void> {
  const { row, decision, reason } = prepared;
  if (decision === "changes" && reason) {
    await db.comment.create({ data: { content: changeRequestCommentHtml(reason), authorId: session.user.id, workItemId: row.id } });
  }
  try {
    const [actor, submission] = await Promise.all([
      db.user.findUnique({ where: { id: session.user.id }, select: { name: true } }),
      lastSubmission(row.id),
    ]);
    const actorName = actor?.name ?? "";
    const code = reviewItemCode(row);
    const recipients = new Set([row.assigneeId, submission?.userId].filter((id): id is string => !!id));
    recipients.delete(session.user.id);
    for (const userId of recipients) {
      await createNotification({
        userId,
        type: decision === "approve" ? "task_review_approved" : "task_review_changes",
        title: decision === "approve" ? REVIEW_NOTICE.approvedTitle(code, row.title) : REVIEW_NOTICE.changesTitle(code, row.title),
        message: decision === "approve" ? REVIEW_NOTICE.approvedMessage(actorName) : REVIEW_NOTICE.changesMessage(actorName, reason ?? ""),
        link: reviewItemHref(row),
      });
    }
  } catch (err) {
    console.error("[task-review] báo kết quả duyệt lỗi", row.id, err);
  }
  if (row.spaceId) revalidatePath(`/spaces/${row.spaceId}/work-items/${row.id}`);
}
