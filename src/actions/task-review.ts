"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isId, readableWorkItemWhere, WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { assertSpaceMemberUser } from "@/lib/work-item-access";
import { isSystemAdmin } from "@/lib/permissions";
import { getAgentUserIds, getSystemUserIds } from "@/lib/system-users-server";
import { createNotification } from "@/lib/notify";
import { parseInput } from "@/lib/validations/goal";
import { WORK_LINKS_MAX } from "@/lib/validations/work-item";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";
import { uploadedFileKey } from "@/lib/upload-route";
import { isClosedStatus } from "@/lib/work-item-status";
import { formatDeadlineFull } from "@/lib/crm/customer-work-model";
import { resultLinksWithEvidence, EVIDENCE_LINK_MAX, EVIDENCE_NOTE_MAX } from "@/lib/work-evidence-model";
import { COMPLETE_TASK_MSG, completeDeniedReason, openChildrenCount } from "@/lib/complete-task-model";
import {
  CHANGE_REQUEST_PREFIX,
  REVIEW_FILES_MAX,
  REVIEW_NOTICE,
  TASK_REVIEW_MSG,
  canDecideTaskReview,
  changeRequestReasonOf,
  reviewHeadNotice,
  reviewResultCommentHtml,
  reviewResultErrors,
  usesTaskReview,
} from "@/lib/task-review-model";
import { lastSubmission, REVIEW_ITEM_SELECT, reviewItemCode, reviewItemHref } from "@/lib/task-review-server";
import { updateWorkItem } from "./work-items";

// Luồng Gửi duyệt của task người (OGS-153, luật: src/lib/task-review-model.ts):
//   - getTaskReviewState: khối đầu task ("Đã gửi cho … lúc …", nút Duyệt / Yêu cầu sửa, hộp "Cần sửa").
//   - getSubmitReviewForm + submitTaskForReview: hộp Gửi duyệt (kết quả bắt buộc + Người duyệt điền sẵn, cho đổi).
// Duyệt / Yêu cầu sửa: decideTaskReview (src/actions/work-items.ts — cần lõi updateWorkItem không đòi quyền sửa).

const idSchema = z.string("Mã không hợp lệ").min(1, "Mã không hợp lệ").max(40, "Mã không hợp lệ");

const submitSchema = z.object(
  {
    workItemId: idSchema,
    reviewerId: z.string("Mã không hợp lệ").max(40, "Mã không hợp lệ"),
    link: z.string("Link không hợp lệ").max(EVIDENCE_LINK_MAX + 200, `Link tối đa ${EVIDENCE_LINK_MAX} ký tự`).nullish(),
    note: z.string("Ghi chú không hợp lệ").max(EVIDENCE_NOTE_MAX + 200, `Ghi chú tối đa ${EVIDENCE_NOTE_MAX} ký tự`).nullish(),
    files: z
      .array(
        z.object({
          fileName: z.string().trim().min(1, "Tên file bắt buộc").max(255, "Tên file tối đa 255 ký tự"),
          fileUrl: z.string().max(500, "Đường dẫn file quá dài"),
          fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES, "File quá lớn"),
          mimeType: z.string().trim().min(1).max(100),
        }),
      )
      .max(REVIEW_FILES_MAX, `Tối đa ${REVIEW_FILES_MAX} file`)
      .nullish(),
  },
  "Thiếu nội dung gửi duyệt",
);

export interface TaskReviewState {
  /** Việc theo luồng Gửi duyệt (có Người duyệt, task người, không phải HR & FIN). false → không hiện gì. */
  reviewFlow: boolean;
  status: string;
  reviewer: { id: string; name: string } | null;
  /** Giờ gửi duyệt gần nhất ("dd/MM/yyyy HH:mm" GMT+7) — null khi chưa có lịch sử. */
  submittedAt: string | null;
  /** Khối đầu task: "pending" = Đã gửi cho … · "changes" = Cần sửa … · null = không hiện. */
  notice: "pending" | "changes" | null;
  changeRequest: { reason: string; by: string; at: string } | null;
  /** Người xem bấm được Duyệt / Yêu cầu sửa (Người duyệt / Admin, việc đang Chờ duyệt). */
  canDecide: boolean;
}

const EMPTY_STATE: TaskReviewState = {
  reviewFlow: false,
  status: "",
  reviewer: null,
  submittedAt: null,
  notice: null,
  changeRequest: null,
  canDecide: false,
};

/** Khối Gửi duyệt ở đầu task. Không xem được việc → như việc không theo luồng (không lộ gì). */
export async function getTaskReviewState(workItemId: string): Promise<TaskReviewState> {
  const session = await requireAuth();
  if (!isId(workItemId)) return EMPTY_STATE;
  const [row, agentIds] = await Promise.all([
    db.workItem.findFirst({
      where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
      select: { ...REVIEW_ITEM_SELECT, reviewer: { select: { id: true, name: true } } },
    }),
    getAgentUserIds(),
  ]);
  if (!row) return EMPTY_STATE;
  const reviewFlow = usesTaskReview({
    reviewerId: row.reviewerId,
    assigneeIsAgent: !!row.assigneeId && agentIds.has(row.assigneeId),
    spaceType: row.space?.type,
  });
  if (!reviewFlow) return { ...EMPTY_STATE, status: row.status };
  const [submission, changeComment] = await Promise.all([
    lastSubmission(row.id),
    db.comment.findFirst({
      where: { workItemId: row.id, content: { startsWith: CHANGE_REQUEST_PREFIX } },
      orderBy: { createdAt: "desc" },
      select: { content: true, createdAt: true, author: { select: { name: true } } },
    }),
  ]);
  const notice = reviewHeadNotice({ reviewFlow, status: row.status, submittedAt: submission?.at, changeRequestAt: changeComment?.createdAt })?.kind ?? null;
  const reason = changeComment ? changeRequestReasonOf(changeComment.content) : null;
  return {
    reviewFlow,
    status: row.status,
    reviewer: row.reviewer,
    submittedAt: submission ? formatDeadlineFull(submission.at) : null,
    notice,
    changeRequest:
      notice === "changes" && changeComment && reason !== null
        ? { reason, by: changeComment.author.name, at: formatDeadlineFull(changeComment.createdAt) }
        : null,
    canDecide:
      row.status === "IN_REVIEW" &&
      canDecideTaskReview({
        reviewerId: row.reviewerId,
        viewerId: session.user.id,
        isAdmin: isSystemAdmin(session),
        viewerIsAgent: agentIds.has(session.user.id),
      }),
  };
}

export interface SubmitReviewForm {
  reviewerId: string;
  /** Người duyệt chọn được: người thật trong space (kèm Người duyệt hiện tại). */
  candidates: { id: string; name: string }[];
  /** Số việc con chưa xong (nhắc trong hộp). */
  openChildren: number;
}

/** Dữ liệu hộp Gửi duyệt. Người gọi phải được bấm nút (người làm / người phụ trách / Admin, việc theo luồng). */
export async function getSubmitReviewForm(workItemId: string): Promise<SubmitReviewForm> {
  const session = await requireAuth();
  const row = await loadSubmitSubject(session, parseInput(idSchema, workItemId));
  const [systemIds, agentIds, members, subtasks, children] = await Promise.all([
    getSystemUserIds(),
    getAgentUserIds(),
    row.spaceId
      ? db.spaceMember.findMany({
          where: { spaceId: row.spaceId, user: { locked: false } },
          select: { user: { select: { id: true, name: true } } },
          orderBy: { user: { name: "asc" } },
        })
      : Promise.resolve([]),
    db.subtask.findMany({ where: { workItemId: row.id }, select: { status: true } }),
    db.workItem.findMany({ where: { parentId: row.id }, select: { status: true } }),
  ]);
  const candidates = members.map((m) => m.user).filter((u) => !systemIds.has(u.id) && !agentIds.has(u.id));
  if (row.reviewer && !candidates.some((c) => c.id === row.reviewer?.id)) candidates.unshift(row.reviewer);
  return {
    reviewerId: row.reviewerId ?? "",
    candidates,
    openChildren: openChildrenCount([...subtasks, ...children].map((r) => r.status)),
  };
}

/** Việc + kiểm quyền bấm Gửi duyệt (xem được, người làm / người phụ trách / Admin, không phải Agent, theo luồng, chưa đóng / chưa gửi). */
async function loadSubmitSubject(session: Awaited<ReturnType<typeof requireAuth>>, workItemId: string) {
  const [row, agentIds] = await Promise.all([
    db.workItem.findFirst({
      where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
      select: { ...REVIEW_ITEM_SELECT, resultLinks: true, reviewer: { select: { id: true, name: true } } },
    }),
    getAgentUserIds(),
  ]);
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const denied = completeDeniedReason({
    viewerId: session.user.id,
    isAdmin: isSystemAdmin(session),
    assigneeId: row.assigneeId,
    managerId: row.managerId,
    agentIds,
  });
  if (denied) throw new ActionError(denied);
  const assigneeIsAgent = !!row.assigneeId && agentIds.has(row.assigneeId);
  if (!usesTaskReview({ reviewerId: row.reviewerId, assigneeIsAgent, spaceType: row.space?.type })) {
    throw new ActionError(TASK_REVIEW_MSG.notApplicable);
  }
  if (isClosedStatus(row.status)) throw new ActionError(COMPLETE_TASK_MSG.alreadyClosed);
  if (row.status === "IN_REVIEW") throw new ActionError(TASK_REVIEW_MSG.alreadyInReview);
  return row;
}

/** Người duyệt mới: thành viên space (hoặc Admin), người thật — không phải bot AI / tài khoản hệ thống / tài khoản đã khoá. */
async function assertHumanReviewer(spaceId: string | null, reviewerId: string): Promise<{ id: string; name: string }> {
  const id = await assertSpaceMemberUser(spaceId, reviewerId, "Người duyệt");
  const [user, systemIds, agentIds] = await Promise.all([
    db.user.findUnique({ where: { id }, select: { id: true, name: true, locked: true } }),
    getSystemUserIds(),
    getAgentUserIds(),
  ]);
  if (!user || user.locked || systemIds.has(id) || agentIds.has(id)) throw new ActionError(TASK_REVIEW_MSG.reviewerNotHuman);
  return { id: user.id, name: user.name };
}

export interface SubmitReviewInput {
  workItemId: string;
  reviewerId: string;
  link?: string | null;
  note?: string | null;
  files?: { fileName: string; fileUrl: string; fileSize: number; mimeType: string }[] | null;
}

/**
 * Bấm "Gửi" trong hộp Gửi duyệt: kiểm hết rồi mới ghi — đổi Người duyệt (nếu đổi) + link vào "Link kết quả" + trạng thái Chờ duyệt trong
 * 1 lần updateWorkItem (quyền sửa việc, luật trạng thái, lịch sử, automation như mọi lối), rồi gắn file, bình luận "Kết quả", báo
 * Người duyệt.
 */
export async function submitTaskForReview(input: SubmitReviewInput): Promise<{ from: string; to: "IN_REVIEW" }> {
  const session = await requireAuth();
  const data = parseInput(submitSchema, input);
  const row = await loadSubmitSubject(session, data.workItemId);
  const errors = reviewResultErrors({ link: data.link, note: data.note, files: data.files });
  const first = errors.form ?? errors.link ?? errors.note;
  if (first) throw new ActionError(first);
  const files = data.files ?? [];
  if (files.some((file) => !uploadedFileKey("workItem", row.id, file.fileUrl))) throw new ActionError(TASK_REVIEW_MSG.invalidFile);
  if (!data.reviewerId) throw new ActionError(TASK_REVIEW_MSG.needReviewer);
  const reviewer = await assertHumanReviewer(row.spaceId, data.reviewerId);

  const patch: Record<string, unknown> = { status: "IN_REVIEW" };
  if (reviewer.id !== row.reviewerId) patch.reviewerId = reviewer.id;
  const links = resultLinksWithEvidence(row.resultLinks, data.link, WORK_LINKS_MAX);
  if (links) patch.resultLinks = links;
  await updateWorkItem(row.id, patch);

  if (files.length > 0) {
    await db.attachment.createMany({
      data: files.map((file) => ({
        workItemId: row.id,
        fileName: file.fileName,
        fileUrl: file.fileUrl,
        fileSize: file.fileSize,
        mimeType: file.mimeType,
        uploadedById: session.user.id,
      })),
    });
  }
  await db.comment.create({
    data: {
      content: reviewResultCommentHtml({ link: data.link, note: data.note, files, reviewerName: reviewer.name }),
      authorId: session.user.id,
      workItemId: row.id,
    },
  });
  if (reviewer.id !== session.user.id) {
    try {
      const actor = await db.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
      await createNotification({
        userId: reviewer.id,
        type: "task_review_request",
        title: REVIEW_NOTICE.requestTitle(reviewItemCode(row), row.title),
        message: REVIEW_NOTICE.requestMessage(actor?.name ?? ""),
        link: reviewItemHref(row),
      });
    } catch (err) {
      console.error("[task-review] báo Người duyệt lỗi", row.id, err);
    }
  }
  if (row.spaceId) revalidatePath(`/spaces/${row.spaceId}/work-items/${row.id}`);
  return { from: row.status, to: "IN_REVIEW" };
}
