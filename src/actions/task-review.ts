"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess, isId, readableWorkItemWhere, WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { assertSpaceMemberUser } from "@/lib/work-item-access";
import { isSystemAdmin } from "@/lib/permissions";
import { getAgentUserIds, getSystemUserIds } from "@/lib/system-users-server";
import { createNotification } from "@/lib/notify";
import { parseInput } from "@/lib/validations/goal";
import { WORK_LINKS_MAX } from "@/lib/validations/work-item";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";
import { uploadedFileKey } from "@/lib/upload-route";
import { isClosedStatus } from "@/lib/work-item-status";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { formatDeadlineFull } from "@/lib/crm/customer-work-model";
import { resultLinksWithEvidence, normalizeEvidenceLink, EVIDENCE_LINK_MAX, EVIDENCE_NOTE_MAX } from "@/lib/work-evidence-model";
import { COMPLETE_TASK_MSG, completeDeniedReason, openChildrenCount } from "@/lib/complete-task-model";
import {
  CHANGE_REQUEST_PREFIX,
  RESULT_COMMENT_PREFIX,
  REVIEW_FILES_MAX,
  REVIEW_NOTICE,
  TASK_REVIEW_MSG,
  changeRequestReasonOf,
  resultCommentHtml,
  reviewHeadNotice,
  reviewResultCommentHtml,
  reviewResultErrors,
} from "@/lib/task-review-model";
import {
  APPROVAL_NOTICE,
  RESULT_LINKS_MAX,
  RESULT_TEXT_MAX,
  TASK_APPROVAL_MSG,
  approvalSteps,
  canDecideApproval,
  resultInputError,
  submitReviewerError,
  type ApprovalLevel,
  type ApprovalStepState,
} from "@/lib/task-approval-model";
import { REVIEW_ITEM_SELECT, reviewItemCode } from "@/lib/task-review-server";
import { workerItemLink } from "@/lib/my-work-item/my-work-item-link-server";
import { approvalActorOf, approvalStateOf, ceoFlagsOf, ceoRecipientIds } from "@/lib/task-approval-server";
import { reviewTurnTargets } from "@/lib/notifications/task-notify";
import { updateWorkItem } from "./work-items";

// Trình / duyệt 2 cấp của việc người (OGS-153 → OGS-172, luật: src/lib/task-approval-model.ts + task-review-model.ts):
//   - getTaskReviewState: khối "Duyệt 2 cấp" ở chi tiết việc (Cấp 1 · Manager, Cấp 2 · CEO, nút Duyệt / Trả sửa) hoặc hộp "Cần sửa".
//   - getSubmitReviewForm + submitTaskForReview: hộp Trình (kết quả bắt buộc — nhập trong hộp hoặc đã Lưu kết quả; việc thường chọn
//     Người duyệt, HR & FIN không phải chọn).
//   - saveTaskResult: nút Lưu kết quả (chữ + link → bình luận "Kết quả" + "Link kết quả").
// Duyệt / Trả sửa: decideTaskReview (src/actions/work-items.ts — cần lõi updateWorkItem không đòi quyền sửa).

const idSchema = z.string("Mã không hợp lệ").min(1, "Mã không hợp lệ").max(40, "Mã không hợp lệ");

const submitSchema = z.object(
  {
    workItemId: idSchema,
    reviewerId: z.string("Mã không hợp lệ").max(40, "Mã không hợp lệ").nullish(),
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

const resultSchema = z.object(
  {
    workItemId: idSchema,
    text: z.string("Kết quả không hợp lệ").max(RESULT_TEXT_MAX + 200, TASK_APPROVAL_MSG.resultTooLong).nullish(),
    links: z.array(z.string("Link không hợp lệ").max(EVIDENCE_LINK_MAX + 200, `Link tối đa ${EVIDENCE_LINK_MAX} ký tự`)).max(RESULT_LINKS_MAX, TASK_APPROVAL_MSG.resultLinksTooMany).nullish(),
  },
  "Thiếu nội dung gửi duyệt",
);

// ---------- Khối "Duyệt 2 cấp" ----------

export interface TaskApprovalStepView {
  level: ApprovalLevel;
  state: ApprovalStepState;
  /** Tên người duyệt: cấp 1 = Người duyệt; cấp 2 = người CEO đã duyệt (chưa duyệt → null, màn ghi "CEO"). */
  name: string | null;
  /** Giờ duyệt "dd/MM/yyyy HH:mm" GMT+7. */
  at: string | null;
}

export interface TaskReviewState {
  /** Việc của người (không phải Agent AI) — false → không hiện khối. */
  reviewFlow: boolean;
  status: string;
  /** Việc HR & FIN (trình thẳng CEO). */
  hrFin: boolean;
  reviewer: { id: string; name: string } | null;
  /** Giờ trình gần nhất ("dd/MM/yyyy HH:mm" GMT+7) — null khi chưa có lịch sử. */
  submittedAt: string | null;
  /** "pending" = Chờ duyệt (khối 2 cấp) · "changes" = vừa bị Trả sửa · null = không hiện. */
  notice: "pending" | "changes" | null;
  changeRequest: { reason: string; by: string; at: string } | null;
  /** Cấp đang chờ (Chờ duyệt) — gửi kèm khi bấm Duyệt / Trả sửa để máy chủ biết việc chưa đổi. */
  pendingLevel: ApprovalLevel | null;
  steps: TaskApprovalStepView[];
  /** Người xem bấm được Duyệt / Trả sửa ở cấp đang chờ. */
  canDecide: boolean;
}

const EMPTY_STATE: TaskReviewState = {
  reviewFlow: false,
  status: "",
  hrFin: false,
  reviewer: null,
  submittedAt: null,
  notice: null,
  changeRequest: null,
  pendingLevel: null,
  steps: [],
  canDecide: false,
};

/** Khối duyệt ở chi tiết việc. Không xem được việc → như việc không theo luồng (không lộ gì). */
export async function getTaskReviewState(workItemId: string): Promise<TaskReviewState> {
  const session = await requireAuth();
  if (!isId(workItemId)) return EMPTY_STATE;
  const row = await db.workItem.findFirst({
    where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
    select: { ...REVIEW_ITEM_SELECT, reviewer: { select: { id: true, name: true } } },
  });
  if (!row) return EMPTY_STATE;
  const [state, actor] = await Promise.all([approvalStateOf(row), approvalActorOf(session)]);
  if (state.assigneeIsAgent) return { ...EMPTY_STATE, status: row.status };
  const changeComment = await db.comment.findFirst({
    where: { workItemId: row.id, content: { startsWith: CHANGE_REQUEST_PREFIX } },
    orderBy: { createdAt: "desc" },
    select: { content: true, createdAt: true, author: { select: { name: true } } },
  });
  const notice = reviewHeadNotice({ reviewFlow: true, status: row.status, submittedAt: state.submittedAt, changeRequestAt: changeComment?.createdAt })?.kind ?? null;
  const reason = changeComment ? changeRequestReasonOf(changeComment.content) : null;
  const steps = row.status === "IN_REVIEW" ? approvalSteps(state.subject, state.round) : [];
  const approverIds = steps.map((s) => s.approverId).filter((id): id is string => !!id);
  const approvers = approverIds.length > 0 ? await db.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true } }) : [];
  const nameOf = (id: string | null) => (id ? (approvers.find((u) => u.id === id)?.name ?? null) : null);
  return {
    reviewFlow: true,
    status: row.status,
    hrFin: isHrFinSpaceType(row.space?.type),
    reviewer: row.reviewer,
    submittedAt: state.submittedAt ? formatDeadlineFull(state.submittedAt) : null,
    notice,
    changeRequest:
      notice === "changes" && changeComment && reason !== null
        ? { reason, by: changeComment.author.name, at: formatDeadlineFull(changeComment.createdAt) }
        : null,
    pendingLevel: state.pending,
    steps: steps.map((s) => ({
      level: s.level,
      state: s.state,
      name: s.state === "approved" ? nameOf(s.approverId) : s.level === 1 && s.state !== "skipped" ? (row.reviewer?.name ?? null) : null,
      at: s.decidedAt ? formatDeadlineFull(s.decidedAt) : null,
    })),
    canDecide: canDecideApproval(state.pending, { actor, assigneeId: row.assigneeId, reviewerId: row.reviewerId }),
  };
}

// ---------- Trình ----------

export interface SubmitReviewForm {
  reviewerId: string;
  /** Người duyệt chọn được: người thật trong space (kèm Người duyệt hiện tại), trừ người làm. */
  candidates: { id: string; name: string }[];
  /** Việc HR & FIN: trình thẳng CEO, không phải chọn Người duyệt. */
  hrFin: boolean;
  /** Đã có kết quả lưu trước (nút Lưu kết quả / Link kết quả) → hộp không bắt nhập thêm. */
  hasResult: boolean;
  /** Số việc con chưa xong (nhắc trong hộp). */
  openChildren: number;
}

/** Dữ liệu hộp Trình. Người gọi phải được trình (người làm / người phụ trách / người có quyền sửa / Quản trị, việc của người). */
export async function getSubmitReviewForm(workItemId: string): Promise<SubmitReviewForm> {
  const session = await requireAuth();
  const row = await loadSubmitSubject(session, parseInput(idSchema, workItemId));
  const [systemIds, agentIds, members, subtasks, children, hasResult] = await Promise.all([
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
    hasSavedResult(row),
  ]);
  const candidates = members.map((m) => m.user).filter((u) => !systemIds.has(u.id) && !agentIds.has(u.id) && u.id !== row.assigneeId);
  if (row.reviewer && row.reviewer.id !== row.assigneeId && !candidates.some((c) => c.id === row.reviewer?.id)) candidates.unshift(row.reviewer);
  return {
    reviewerId: row.reviewerId && row.reviewerId !== row.assigneeId ? row.reviewerId : "",
    candidates,
    hrFin: isHrFinSpaceType(row.space?.type),
    hasResult,
    openChildren: openChildrenCount([...subtasks, ...children].map((r) => r.status)),
  };
}

/** Đã có kết quả: "Link kết quả" hoặc bình luận "Kết quả" (OGS-153 lúc gửi / OGS-172 nút Lưu kết quả). */
async function hasSavedResult(row: { id: string; resultLinks: string[] }): Promise<boolean> {
  if (row.resultLinks.some((l) => l.trim())) return true;
  return (await db.comment.count({ where: { workItemId: row.id, content: { startsWith: RESULT_COMMENT_PREFIX } } })) > 0;
}

/** Người được trình / lưu kết quả: người làm, người phụ trách, Quản trị (như nút Hoàn thành) hoặc người có quyền sửa việc. */
async function assertCanSubmit(session: AuthSession, row: { id: string; assigneeId: string | null; managerId: string | null }, agentIds: ReadonlySet<string>) {
  const denied = completeDeniedReason({
    viewerId: session.user.id,
    isAdmin: isSystemAdmin(session),
    assigneeId: row.assigneeId,
    managerId: row.managerId,
    agentIds,
  });
  if (!denied) return;
  if (denied === COMPLETE_TASK_MSG.agentTask) throw new ActionError(TASK_APPROVAL_MSG.agentTask);
  const canEdit = await assertWorkItemAccess(session, row.id, "edit").then(() => true, () => false);
  if (!canEdit) throw new ActionError(TASK_APPROVAL_MSG.submitDenied);
}

/** Việc + kiểm quyền Trình (xem được, được trình, việc của người, chưa đóng / chưa trình). */
async function loadSubmitSubject(session: AuthSession, workItemId: string) {
  const [row, agentIds] = await Promise.all([
    db.workItem.findFirst({
      where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] },
      select: { ...REVIEW_ITEM_SELECT, resultLinks: true, reviewer: { select: { id: true, name: true } } },
    }),
    getAgentUserIds(),
  ]);
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  await assertCanSubmit(session, row, agentIds);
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
  /** Việc thường: bắt buộc. HR & FIN: bỏ trống (trình thẳng CEO). */
  reviewerId?: string | null;
  link?: string | null;
  note?: string | null;
  files?: { fileName: string; fileUrl: string; fileSize: number; mimeType: string }[] | null;
}

/**
 * Bấm "Gửi" trong hộp Trình / POST /api/v1/tasks/:id/submit: kiểm hết rồi mới ghi — đổi Người duyệt (nếu đổi) + link vào "Link kết quả"
 * + trạng thái Chờ duyệt trong 1 lần updateWorkItem (quyền sửa việc, luật trạng thái, lịch sử, automation như mọi lối), rồi gắn file,
 * bình luận "Kết quả", báo Người duyệt (chờ cấp 1) hoặc người có vai trò ceo (trình thẳng CEO).
 */
export async function submitTaskForReview(input: SubmitReviewInput): Promise<{ from: string; to: "IN_REVIEW"; level: ApprovalLevel }> {
  const session = await requireAuth();
  const data = parseInput(submitSchema, input);
  const row = await loadSubmitSubject(session, data.workItemId);
  const files = data.files ?? [];
  const hasNewResult = !!(data.link?.trim() || data.note?.trim() || files.length > 0);
  if (hasNewResult) {
    const errors = reviewResultErrors({ link: data.link, note: data.note, files });
    const first = errors.form ?? errors.link ?? errors.note;
    if (first) throw new ActionError(first);
  } else if (!(await hasSavedResult(row))) {
    throw new ActionError(TASK_REVIEW_MSG.needResult);
  }
  if (files.some((file) => !uploadedFileKey("workItem", row.id, file.fileUrl))) throw new ActionError(TASK_REVIEW_MSG.invalidFile);
  const reviewerError = submitReviewerError({ spaceType: row.space?.type, reviewerId: data.reviewerId, assigneeId: row.assigneeId, needReviewer: TASK_REVIEW_MSG.needReviewer });
  if (reviewerError) throw new ActionError(reviewerError);
  const reviewer = data.reviewerId ? await assertHumanReviewer(row.spaceId, data.reviewerId) : null;

  const patch: Record<string, unknown> = { status: "IN_REVIEW" };
  if (reviewer && reviewer.id !== row.reviewerId) patch.reviewerId = reviewer.id;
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
  // Cấp chờ ngay sau khi trình: Người duyệt là CEO / Quản trị, HR & FIN, chưa có Người duyệt → trình thẳng CEO.
  const reviewerId = reviewer?.id ?? row.reviewerId;
  const reviewerIsCeo = !!reviewerId && ((await ceoFlagsOf([reviewerId])).get(reviewerId) ?? false);
  const toCeo = isHrFinSpaceType(row.space?.type) || !reviewerId || reviewerIsCeo;
  const level: ApprovalLevel = toCeo ? 2 : 1;
  if (hasNewResult) {
    await db.comment.create({
      data: {
        content: reviewResultCommentHtml({ link: data.link, note: data.note, files, reviewerName: toCeo ? "CEO" : (reviewer?.name ?? row.reviewer?.name ?? "") }),
        authorId: session.user.id,
        workItemId: row.id,
      },
    });
  }
  try {
    const actor = await db.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
    const recipients = toCeo ? await ceoRecipientIds() : reviewerId ? [reviewerId] : [];
    // OGS-180 / OGS-301: updateWorkItem đưa việc vào Chờ duyệt đã báo người thấy việc trong hàng "Chờ tôi duyệt" (Người duyệt; việc Tài
    // chính / Nhân sự → mọi CEO) → không báo lại, mỗi người chỉ 1 thông báo.
    const notified = new Set(
      await reviewTurnTargets(session.user.id, row.id, {
        prevStatus: row.status,
        nextStatus: "IN_REVIEW",
        prevReviewerId: row.reviewerId,
        nextReviewerId: reviewerId,
      }).catch(() => []),
    );
    for (const userId of new Set(recipients)) {
      if (userId === session.user.id || userId === reviewerId || notified.has(userId)) continue;
      await createNotification({
        userId,
        type: "task_review_request",
        title: toCeo ? APPROVAL_NOTICE.ceoTitle(reviewItemCode(row), row.title) : REVIEW_NOTICE.requestTitle(reviewItemCode(row), row.title),
        message: toCeo ? APPROVAL_NOTICE.submitCeoMessage(actor?.name ?? "") : REVIEW_NOTICE.requestMessage(actor?.name ?? ""),
        link: await workerItemLink(row.spaceId, row.id),
      });
    }
  } catch (err) {
    console.error("[task-review] báo người duyệt lỗi", row.id, err);
  }
  if (row.spaceId) revalidatePath(`/spaces/${row.spaceId}/work-items/${row.id}`);
  return { from: row.status, to: "IN_REVIEW", level };
}

// ---------- Lưu kết quả ----------

export interface SaveTaskResultInput {
  workItemId: string;
  text?: string | null;
  links?: string[] | null;
}

/**
 * Nút "Lưu kết quả" / POST /api/v1/tasks/:id/result: chữ + link (ít nhất 1). Link thêm vào "Link kết quả" (qua updateWorkItem — quyền sửa,
 * lịch sử), rồi bình luận "Kết quả". Việc đang Chờ duyệt / đã đóng vẫn lưu được (bổ sung kết quả); việc của Agent thì không.
 */
export async function saveTaskResult(input: SaveTaskResultInput): Promise<{ id: string; resultLinks: string[] }> {
  const session = await requireAuth();
  const data = parseInput(resultSchema, input);
  const [row, agentIds] = await Promise.all([
    db.workItem.findFirst({
      where: { AND: [{ id: data.workItemId }, readableWorkItemWhere(session)] },
      select: { id: true, spaceId: true, assigneeId: true, managerId: true, resultLinks: true },
    }),
    getAgentUserIds(),
  ]);
  if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
  await assertCanSubmit(session, row, agentIds);
  const error = resultInputError({ text: data.text, links: data.links });
  if (error) throw new ActionError(error);
  const links: string[] = [];
  for (const raw of (data.links ?? []).map((l) => l.trim()).filter(Boolean)) {
    if (raw.length > EVIDENCE_LINK_MAX) throw new ActionError(`Link tối đa ${EVIDENCE_LINK_MAX} ký tự`);
    const link = normalizeEvidenceLink(raw);
    if (!link) throw new ActionError("Link không hợp lệ — dán link bắt đầu bằng http:// hoặc https://");
    if (!links.includes(link)) links.push(link);
  }
  let resultLinks = row.resultLinks;
  for (const link of links) resultLinks = resultLinksWithEvidence(resultLinks, link, WORK_LINKS_MAX) ?? resultLinks;
  if (resultLinks !== row.resultLinks) await updateWorkItem(row.id, { resultLinks });
  await db.comment.create({ data: { content: resultCommentHtml({ text: data.text, links }), authorId: session.user.id, workItemId: row.id } });
  if (row.spaceId) revalidatePath(`/spaces/${row.spaceId}/work-items/${row.id}`);
  return { id: row.id, resultLinks };
}
