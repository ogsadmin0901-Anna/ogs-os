import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess, WORK_ITEM_NOT_FOUND, type AccessibleWorkItem } from "@/lib/authz";
import { isSystemAdmin, type AuthzSession } from "@/lib/permissions";
import { getAgentUserIds, getSystemUserIds } from "@/lib/system-users-server";
import { createNotification } from "@/lib/notify";
import { parseInput } from "@/lib/validations/goal";
import {
  APPROVAL_CEO_ROLE_KEYS,
  hasCeoApprovalRole,
  APPROVAL_NOTICE,
  TASK_APPROVAL_MSG,
  approvalDecideError,
  approvalLockError,
  approveOutcome,
  currentRoundRecords,
  pendingApprovalLevel,
  type ApprovalActor,
  type ApprovalLevel,
  type ApprovalRecord,
  type ApprovalSubject,
} from "@/lib/task-approval-model";
import {
  REVIEW_NOTICE,
  REVIEW_REASON_MAX,
  TASK_REVIEW_MSG,
  changeRequestCommentHtml,
  changeRequestReasonError,
  type TaskReviewDecision,
} from "@/lib/task-review-model";
import { lastSubmission, REVIEW_ITEM_SELECT, reviewItemCode } from "@/lib/task-review-server";
import { workerItemLink } from "@/lib/my-work-item/my-work-item-link-server";

// Duyệt 2 cấp (OGS-172, luật thuần: src/lib/task-approval-model.ts) — phần máy chủ: ai là CEO, cấp đang chờ của 1 việc, ghi dòng duyệt
// (khoá theo việc — 2 người bấm cùng lúc chỉ 1 người ghi được), khoá Chờ duyệt → Hoàn thành ở mọi đường đổi trạng thái, thông báo.
// Bước đổi trạng thái nằm ở decideTaskReview (src/actions/work-items.ts) để dùng chung lõi updateWorkItem (không đòi quyền sửa việc).

type Db = typeof db;

// ---------- CEO / bot ----------

/** Ai là CEO / Quản trị (vai trò ceo / v63_ceo — OGS-201, role isAdmin, enum ADMIN) — không tính bot AI / tài khoản hệ thống. */
export async function ceoFlagsOf(userIds: readonly (string | null | undefined)[]): Promise<Map<string, boolean>> {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  const out = new Map<string, boolean>();
  if (ids.length === 0) return out;
  const [users, agentIds, systemIds] = await Promise.all([
    db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, role: true, roleAssignments: { select: { role: { select: { key: true, isAdmin: true } } } } },
    }),
    getAgentUserIds(),
    getSystemUserIds(),
  ]);
  for (const user of users) {
    const bot = agentIds.has(user.id) || systemIds.has(user.id);
    const ceo = user.role === "ADMIN" || user.roleAssignments.some((a) => a.role.isAdmin) || hasCeoApprovalRole(user.roleAssignments.map((a) => a.role.key));
    out.set(user.id, ceo && !bot);
  }
  return out;
}

/** Người bấm (CEO / Quản trị? bot?). */
export async function approvalActorOf(session: AuthzSession): Promise<ApprovalActor> {
  const id = session.user.id;
  const [flags, agentIds, systemIds] = await Promise.all([ceoFlagsOf([id]), getAgentUserIds(), getSystemUserIds()]);
  const isAgent = agentIds.has(id) || systemIds.has(id);
  return { id, isAgent, isCeo: !isAgent && (isSystemAdmin(session) || (flags.get(id) ?? false)) };
}

/** Người nhận thông báo cấp CEO: người có vai trò ceo / v63_ceo (chưa khoá, không phải bot). Chưa ai có → Quản trị (enum ADMIN). */
export async function ceoRecipientIds(): Promise<string[]> {
  const [agentIds, systemIds] = await Promise.all([getAgentUserIds(), getSystemUserIds()]);
  const human = (rows: { id: string }[]) => rows.map((r) => r.id).filter((id) => !agentIds.has(id) && !systemIds.has(id));
  const ceos = human(
    await db.user.findMany({
      where: { locked: false, roleAssignments: { some: { role: { key: { in: [...APPROVAL_CEO_ROLE_KEYS] } } } } },
      select: { id: true },
      take: 50,
    }),
  );
  if (ceos.length > 0) return ceos;
  return human(await db.user.findMany({ where: { locked: false, role: "ADMIN" }, select: { id: true }, take: 50 }));
}

// ---------- Cấp đang chờ của 1 việc ----------

export const APPROVAL_ITEM_SELECT = { ...REVIEW_ITEM_SELECT } as const;

export interface ApprovalItemRow {
  id: string;
  title: string;
  status: string;
  spaceId: string | null;
  assigneeId: string | null;
  managerId: string | null;
  reviewerId: string | null;
  taskCode: string | null;
  taskNumber: number | null;
  space: { key: string; type: string } | null;
}

export interface ApprovalState {
  subject: ApprovalSubject;
  /** Dòng duyệt của vòng hiện tại (cũ → mới). */
  round: (ApprovalRecord & { id: string; reason: string | null })[];
  pending: ApprovalLevel | null;
  assigneeIsAgent: boolean;
  submittedAt: Date | null;
}

/** Cấp đang chờ + dòng duyệt của vòng hiện tại. `client` = transaction đang giữ khoá việc (đọc lại trong khoá). */
export async function approvalStateOf(row: ApprovalItemRow, client: Db | Parameters<Parameters<Db["$transaction"]>[0]>[0] = db): Promise<ApprovalState> {
  const [submission, records, agentIds, flags] = await Promise.all([
    lastSubmission(row.id),
    client.taskApproval.findMany({
      where: { taskId: row.id },
      select: { id: true, level: true, decision: true, approverId: true, reason: true, decidedAt: true },
      orderBy: { decidedAt: "asc" },
      take: 200,
    }),
    getAgentUserIds(),
    ceoFlagsOf([row.reviewerId]),
  ]);
  const subject: ApprovalSubject = {
    status: row.status,
    spaceType: row.space?.type,
    reviewerId: row.reviewerId,
    reviewerIsCeo: !!row.reviewerId && (flags.get(row.reviewerId) ?? false),
  };
  const round = currentRoundRecords(records, submission?.at);
  return {
    subject,
    round,
    pending: pendingApprovalLevel(subject, round),
    assigneeIsAgent: !!row.assigneeId && agentIds.has(row.assigneeId),
    submittedAt: submission?.at ?? null,
  };
}

// ---------- Khoá máy chủ (mọi đường đổi trạng thái) ----------

export interface ApprovalLockTarget {
  /** Trạng thái / người làm ĐANG CÓ trong DB (trước bản sửa). */
  fromStatus: string | null | undefined;
  assigneeId: string | null | undefined;
  toStatus: string;
  actor: AuthzSession;
}

/** Lỗi khoá Chờ duyệt → Hoàn thành hoặc null. Chỉ đọc DB khi đúng bước đó. */
export async function approvalLockErrorOf(target: ApprovalLockTarget): Promise<string | null> {
  if (target.fromStatus !== "IN_REVIEW" || target.toStatus !== "DONE") return null;
  const [agentIds, actor] = await Promise.all([getAgentUserIds(), approvalActorOf(target.actor)]);
  return approvalLockError({
    fromStatus: target.fromStatus,
    toStatus: target.toStatus,
    assigneeId: target.assigneeId,
    assigneeIsAgent: !!target.assigneeId && agentIds.has(target.assigneeId),
    actor,
  });
}

/**
 * CEO / Quản trị đưa việc Chờ duyệt → Hoàn thành bằng đường khác (Board, đổi hàng loạt, PATCH API, MCP, Bug liên kết) → ghi dòng duyệt
 * cấp 2 (spec mục 5). Việc của Agent không ghi. Lỗi ghi chỉ log (trạng thái đã lưu).
 */
export async function recordDirectCeoApproval(items: readonly { id: string; assigneeId: string | null }[], actorId: string): Promise<void> {
  if (items.length === 0) return;
  try {
    const agentIds = await getAgentUserIds();
    const ids = items.filter((i) => !i.assigneeId || !agentIds.has(i.assigneeId)).map((i) => i.id);
    if (ids.length === 0) return;
    await db.taskApproval.createMany({ data: ids.map((taskId) => ({ taskId, level: 2, approverId: actorId, decision: "APPROVED" as const })) });
  } catch (err) {
    console.error("[task-approval] ghi dòng duyệt cấp CEO lỗi", err);
  }
}

// ---------- Duyệt / Trả sửa ----------

export interface TaskDecisionInput {
  workItemId: string;
  decision: TaskReviewDecision;
  /** Bắt buộc khi decision = "changes". */
  reason?: string | null;
  /** Cấp người bấm đang thấy chờ — khác cấp đang chờ thật (người khác vừa duyệt) → "Việc đã thay đổi, tải lại". */
  expectedLevel?: number | null;
}

const decisionSchema = z.object(
  {
    workItemId: z.string("Mã không hợp lệ").min(1, "Mã không hợp lệ").max(40, "Mã không hợp lệ"),
    decision: z.enum(["approve", "changes"], "Thiếu quyết định"),
    reason: z.string().max(REVIEW_REASON_MAX + 200, TASK_REVIEW_MSG.reasonTooLong).nullish(),
    expectedLevel: z.union([z.literal(1), z.literal(2)], "Thiếu quyết định").nullish(),
  },
  "Thiếu quyết định",
);

export interface PreparedTaskDecision {
  target: AccessibleWorkItem;
  decision: TaskReviewDecision;
  /** Cấp vừa ghi. */
  level: ApprovalLevel;
  /** Trạng thái sau: Chờ duyệt (Manager duyệt, chờ CEO) / Hoàn thành / Đang làm. */
  toStatus: "IN_REVIEW" | "DONE" | "IN_PROGRESS";
  reason: string | null;
  /** Dòng task_approvals vừa ghi (xoá lại nếu bước đổi trạng thái lỗi). */
  recordId: string;
  row: ApprovalItemRow;
}

/**
 * Kiểm + ghi dòng duyệt TRONG khoá của việc: xem được việc, không phải việc của Agent, việc còn Chờ duyệt và cấp đang chờ khớp, người bấm
 * được quyết ở cấp đó, Trả sửa có lý do. 2 người bấm cùng lúc → người sau nhận "Việc đã thay đổi, tải lại" (vòng đã chốt / cấp đã đổi).
 */
export async function prepareTaskDecision(session: AuthzSession, input: TaskDecisionInput): Promise<PreparedTaskDecision> {
  const { workItemId, decision, reason, expectedLevel } = parseInput(decisionSchema, input);
  const target = await assertWorkItemAccess(session, workItemId, "read");
  let cleanReason: string | null = null;
  if (decision === "changes") {
    const error = changeRequestReasonError(reason);
    if (error) throw new ActionError(error);
    cleanReason = (reason ?? "").trim();
  }
  const actor = await approvalActorOf(session);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-approval:${target.id}`}))`;
    const row = await tx.workItem.findUnique({ where: { id: target.id }, select: APPROVAL_ITEM_SELECT });
    if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
    const state = await approvalStateOf(row, tx);
    if (state.assigneeIsAgent) throw new ActionError(TASK_APPROVAL_MSG.agentTask);
    if (expectedLevel && state.pending !== null && state.pending !== expectedLevel) throw new ActionError(TASK_APPROVAL_MSG.stale);
    const denied = approvalDecideError(state.pending, { actor, assigneeId: row.assigneeId, reviewerId: row.reviewerId });
    if (denied) throw new ActionError(denied);
    const pending = state.pending as ApprovalLevel;
    const outcome = decision === "approve" ? approveOutcome(pending, actor.isCeo) : { level: pending, toStatus: "IN_PROGRESS" as const };
    const record = await tx.taskApproval.create({
      data: {
        taskId: row.id,
        level: outcome.level,
        approverId: actor.id,
        decision: decision === "approve" ? "APPROVED" : "CHANGES_REQUESTED",
        reason: cleanReason,
      },
      select: { id: true },
    });
    return { target, decision, level: outcome.level, toStatus: outcome.toStatus, reason: cleanReason, recordId: record.id, row };
  });
}

/** Bước đổi trạng thái lỗi (vd việc vừa bị đổi, thiếu minh chứng) → bỏ dòng vừa ghi. */
export async function undoTaskDecision(prepared: PreparedTaskDecision): Promise<void> {
  await db.taskApproval.deleteMany({ where: { id: prepared.recordId } }).catch((err: unknown) => {
    console.error("[task-approval] xoá dòng duyệt lỗi", prepared.recordId, err);
  });
}

async function notifyMany(userIds: Iterable<string>, skip: string, data: { type: string; title: string; message: string; link: string | null }) {
  for (const userId of new Set(userIds)) {
    if (userId === skip) continue;
    await createNotification({ userId, ...data });
  }
}

/**
 * Sau khi lưu: Trả sửa → bình luận "Yêu cầu sửa: …" + báo người làm (và người đã trình). Manager duyệt cấp 1 → báo người có vai trò ceo.
 * CEO duyệt → báo người làm. Lỗi thông báo chỉ ghi log.
 */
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
    // OGS-242: thông báo trong Ogs OS về Task của người → màn việc gọn.
    const link = await workerItemLink(row.spaceId, row.id);
    const doers = [row.assigneeId, submission?.userId].filter((id): id is string => !!id);
    if (decision === "changes") {
      await notifyMany(doers, session.user.id, {
        type: "task_review_changes",
        title: REVIEW_NOTICE.changesTitle(code, row.title),
        message: REVIEW_NOTICE.changesMessage(actorName, reason ?? ""),
        link,
      });
    } else if (prepared.toStatus === "IN_REVIEW") {
      await notifyMany(await ceoRecipientIds(), session.user.id, {
        type: "task_review_request",
        title: APPROVAL_NOTICE.ceoTitle(code, row.title),
        message: APPROVAL_NOTICE.ceoMessage(actorName),
        link,
      });
    } else {
      await notifyMany(doers, session.user.id, {
        type: "task_review_approved",
        title: REVIEW_NOTICE.approvedTitle(code, row.title),
        message: REVIEW_NOTICE.approvedMessage(actorName),
        link,
      });
    }
  } catch (err) {
    console.error("[task-approval] báo kết quả duyệt lỗi", row.id, err);
  }
  if (row.spaceId) {
    revalidatePath(`/spaces/${row.spaceId}/work-items/${row.id}`);
    revalidatePath(`/spaces/${row.spaceId}/approvals`);
  }
}
