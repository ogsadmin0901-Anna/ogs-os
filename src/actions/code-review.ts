"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { assertSubtaskAccess, assertWorkItemAccess, type AccessibleWorkItem, type AuthzSession } from "@/lib/authz";
import { plainTextToHtml } from "@/lib/plain-html";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { lockRef, logActivity, readAiState, readAiStep, taskCodeOf, writeAiState, writeAiStep } from "@/lib/agent/task-ref";
import { commentScope, type TaskRef } from "@/lib/agent/task-ref-model";
import { isCodeApprover } from "@/lib/agent/code-review";
import { isCodeBlockState, parseCodeReview, type CodeBlockState, type CodeReviewView, type ReviewTarget } from "@/lib/agent/code-review-view";
import { htmlToText } from "@/lib/agent/markdown";
import { lastDevComment, mergeConflictOf } from "@/lib/agent/pipeline-chip";
import { releaseFlags } from "@/lib/work-stage-model";
import { notifyHumanStepOf, settleAiDone } from "@/lib/agent/tasks";
import { reopenDoneItem } from "@/lib/agent/send-back";
import { workflowForRef } from "@/lib/agent/workflow";
import { approveCommentFor, isPointerState, nextTarget, type NextTarget } from "@/lib/agent/workflow-flow-model";
import type { PointerStepInfo } from "@/lib/agent/human-step-model";
import { activePerson, userNames } from "@/lib/agent/step-doers";
import { ITEM_MANAGER_DOER } from "@/lib/agent/workflow-model";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// "Duyệt code" / "Góp ý" khi US ở ai:cho-duyet-code (docs/superpowers/specs/2026-11-10-project-file-pic-discovery-design.md mục 4.3).
// ĐƯỜNG DUY NHẤT rời bước chờ duyệt code (đường bot /state luôn 403 — HUMAN_ONLY_EDGES). Ai bấm được: canApproveCode (PIC dự án chứa
// US; US ngoài dự án / dự án chưa có PIC: người tạo US; admin luôn được; người thật — bot không bao giờ, kể cả bot ADMIN).
// Duyệt → bước kế sau "Người duyệt code" theo quy trình (thường ai:dang-gop — bộ chạy Dev gộp nhánh US vào nhánh dev; quy trình tắt bước
// gộp → ai:xong / bước người sau gộp, PR để mở; có bước tự thêm sau duyệt → bước đó). Quy trình chỉ định người duyệt → CHỈ người đó +
// admin (owner Q1). Góp ý → ai:dang-code +
// bình luận góp ý (Dev đọc như góp ý người).
// Yêu cầu sửa tiếp (US đã xong, code đã gộp) → ai:dang-code + bình luận yêu cầu + việc DONE mở lại Đang làm: Dev làm tiếp trên cùng
// nhánh, mở PR mới (PR cũ đã gộp) rồi đi lại vòng kiểm / duyệt.
// Bình luận THƯỜNG của người ở 2 bước này: Agent PO đọc — yêu cầu sửa thì trả Dev y như 2 nút (lib/agent/send-back.ts, cùng luật ai bấm
// được), hỏi thì trả lời.

const NOT_APPROVER = "Chỉ người phụ trách / PIC dự án (hoặc người tạo việc / admin) duyệt code";
const subtaskIdOf = (ref: TaskRef): string | undefined => (ref.kind === "subtask" ? ref.id : undefined);
const NOT_WAITING = "Việc không còn chờ duyệt code — tải lại trang";
const NOT_DONE = "Việc không còn ở bước Xong — tải lại trang";
const NOTE_MAX = 2000;
/** Field lịch sử việc khi đổi nhãn dây chuyền AI (như src/actions/project-plan.ts). */
const AI_STATE_FIELD = "aiState";

const idSchema = z.string().trim().min(1).max(40);
/** { workItemId } | { subtaskId } (ReviewTarget) — đúng 1 khoá, thêm `extra` (góp ý / yêu cầu). */
function targetSchema<E extends z.ZodRawShape>(extra: E) {
  return z.union([z.strictObject({ workItemId: idSchema, ...extra }), z.strictObject({ subtaskId: idSchema, ...extra })]);
}
const refSchema = targetSchema({});
const changesSchema = targetSchema({
  note: z.string().trim().min(1, "Nhập góp ý cho Agent Dev").max(NOTE_MAX, `Góp ý tối đa ${NOTE_MAX} ký tự`),
});
const followUpSchema = targetSchema({
  note: z.string().trim().min(1, "Nhập việc cần Agent Dev sửa / làm thêm").max(NOTE_MAX, `Yêu cầu tối đa ${NOTE_MAX} ký tự`),
});

/** Việc đã kiểm xem được: TaskRef + việc cha (với subtask) / chính việc — luật "ai duyệt" luôn tính trên work item này. */
async function loadTarget(session: AuthzSession, target: ReviewTarget): Promise<{ ref: TaskRef; item: AccessibleWorkItem }> {
  if ("subtaskId" in target) {
    const { subtask, workItem } = await assertSubtaskAccess(session, target.subtaskId, "read");
    return { ref: { kind: "subtask", id: subtask.id, parentId: workItem.id, spaceId: workItem.spaceId }, item: workItem };
  }
  const item = await assertWorkItemAccess(session, target.workItemId, "read");
  return { ref: { kind: "workItem", id: item.id, spaceId: item.spaceId }, item };
}

/** Việc xem được, thuộc space, người gọi được duyệt code (subtask: quyền duyệt của việc cha). */
async function loadReviewable(session: AuthzSession, target: ReviewTarget): Promise<{ ref: TaskRef; spaceId: string }> {
  const { ref, item } = await loadTarget(session, target);
  if (!item.spaceId) throw new ActionError(NOT_WAITING);
  if (!(await isCodeApprover(session, item, subtaskIdOf(ref)))) throw new ActionError(NOT_APPROVER);
  return { ref: { ...ref, spaceId: item.spaceId }, spaceId: item.spaceId };
}

/**
 * Trong 1 transaction, khoá dòng như transitionTask (src/lib/agent/tasks.ts): việc phải đang ở `from` (2 người bấm cùng lúc / bot vừa
 * báo kẹt → người sau nhận lỗi), đổi trạng thái AI sang `to` (nhãn với work item, cột với subtask), ghi bình luận NGƯỜI (vào subtask
 * nếu là subtask) + 1 dòng lịch sử; `reopen` = việc DONE mở lại.
 */
async function leaveCodeReview(
  session: AuthzSession,
  { ref, spaceId }: { ref: TaskRef; spaceId: string },
  to: AiState,
  commentHtml: string,
  { from = AI_STATES.CODE_REVIEW, reopen = false, nextPointer = null }: { from?: CodeBlockState; reopen?: boolean; nextPointer?: string | null } = {},
): Promise<string> {
  // Quy trình tắt bước gộp (lib/agent/workflow-flow-model.ts): Duyệt code → Xong luôn (PR để mở, người gộp) thay vì Đang gộp.
  const settleDone = to === AI_STATES.DONE;
  const status = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await lockRef(tx, ref);
    const current = await readAiState(tx, ref);
    if (current !== from) throw new ActionError(from === AI_STATES.DONE ? NOT_DONE : NOT_WAITING);
    // Con trỏ bước tự thêm: vào bước tự thêm kế → id bước; trạng thái khác → bỏ.
    await writeAiStep(tx, ref, session.user.id, await readAiStep(tx, ref), nextPointer);
    await writeAiState(tx, ref, to);
    await tx.comment.create({ data: { ...commentScope(ref), authorId: session.user.id, content: commentHtml } });
    await logActivity(tx, ref, session.user.id, AI_STATE_FIELD, current, to);
    if (reopen) await reopenDoneItem(tx, ref, session.user.id);
    if (settleDone) await settleAiDone(tx, ref, session.user.id);
    const row =
      ref.kind === "subtask"
        ? await tx.subtask.findUniqueOrThrow({ where: { id: ref.id }, select: { status: true } })
        : await tx.workItem.findUniqueOrThrow({ where: { id: ref.id }, select: { status: true } });
    return row.status;
  });
  // OGS-326: việc tạo từ góp ý vừa Xong / mở lại → luồng trả lời góp ý (+ báo người gửi khi Xong).
  if (ref.kind === "workItem" && (settleDone || reopen)) await syncFeedbackThreadForWorkItems([ref.id], session.user.id);
  // Sang bước NGƯỜI tự thêm → báo người làm bước (lỗi chỉ ghi log).
  if (to === AI_STATES.HUMAN_STEP) {
    const target = ref.kind === "subtask" ? { workItemId: ref.parentId, subtaskId: ref.id } : { workItemId: ref.id };
    await notifyHumanStepOf(ref, target, session.user.id, await taskCodeOf(ref));
  }
  // Trạng thái + bình luận đổi → trang việc, Backlog / Timeline / Calendar của space.
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return status;
}

/**
 * Duyệt code: ai:cho-duyet-code → bước kế sau "Người duyệt code" (thường ai:dang-gop + "✅ Duyệt code — gộp vào nhánh dev"). Quy trình
 * tắt bước gộp → Xong / bước người sau gộp + ghi rõ "người gộp PR" (bộ chạy Dev không gộp).
 */
export async function approveCode(input: ReviewTarget): Promise<void> {
  const session = await requireAuth();
  const target = parseInput(refSchema, input);
  const item = await loadReviewable(session, target);
  const wf = await workflowForRef(db, item.ref);
  const next: NextTarget = nextTarget(wf, "approve") ?? { state: AI_STATES.MERGING, step: null };
  const nextPointer = next.step && isPointerState(next.state) ? next.step.id : null;
  await leaveCodeReview(session, item, next.state, plainTextToHtml(approveCommentFor(wf, next)), { nextPointer });
}

/** Góp ý (bắt buộc 1–2000 ký tự): ai:cho-duyet-code → ai:dang-code + bình luận góp ý — Agent Dev sửa tiếp trên cùng nhánh. */
export async function requestCodeChanges(input: ReviewTarget & { note: string }): Promise<void> {
  const session = await requireAuth();
  const { note, ...target } = parseInput(changesSchema, input);
  const item = await loadReviewable(session, target);
  // Việc người đã chuyển Done tay khi còn chờ duyệt code → mở lại Đang làm (không DONE thì không đổi).
  await leaveCodeReview(session, item, AI_STATES.CODING, plainTextToHtml(note), { reopen: true });
}

/**
 * Yêu cầu sửa tiếp (bắt buộc 1–2000 ký tự) khi việc đã xong: ai:xong → ai:dang-code + bình luận yêu cầu, việc DONE → Đang làm. Cùng người
 * bấm được như Duyệt code / Góp ý. Agent Dev đọc như góp ý người (sửa / làm thêm trên cùng nhánh, PR mới).
 */
export async function requestFollowUp(input: ReviewTarget & { note: string }): Promise<{ status: string }> {
  const session = await requireAuth();
  const { note, ...target } = parseInput(followUpSchema, input);
  const item = await loadReviewable(session, target);
  const status = await leaveCodeReview(session, item, AI_STATES.CODING, plainTextToHtml(note), { from: AI_STATES.DONE, reopen: true });
  return { status };
}

const IMAGE_ATTACHMENTS = {
  where: { mimeType: { startsWith: "image/" } },
  select: {
    mimeType: true,
    fileUrl: true,
    fileName: true,
    createdAt: true,
    uploadedBy: { select: { agentTokens: { select: { id: true }, take: 1 }, agentRoleProfiles: { select: { role: true } } } },
  },
} as const;

/** Bình luận DEV-AI gần nhất cần đọc để biết Dev đang làm gì (lastDevComment bỏ ĐANG SỬA / câu hỏi xen giữa). */
const DEV_NOTE_SCAN = 10;

/** Bình luận DEV-AI mới nhất có nghĩa của việc (bot; pipeline-chip.ts lastDevComment) — chữ đã bỏ HTML; không có → null. */
async function readLastDevComment(ref: TaskRef): Promise<string | null> {
  const rows = await db.comment.findMany({
    where: { ...commentScope(ref), content: { contains: "DEV-AI" }, author: { agentTokens: { some: {} } } },
    orderBy: { createdAt: "desc" },
    take: DEV_NOTE_SCAN,
    select: { content: true, createdAt: true },
  });
  return lastDevComment(rows.map((r) => ({ text: htmlToText(r.content), authorIsBot: true, createdAt: r.createdAt })));
}

/** Bước dây chuyền AI của việc cho chip ở đầu panel (pipeline-chip.ts pipelineChip). */
export interface AiPipelineInfo {
  state: AiState | null;
  /** Chỉ đọc khi đang code (ca gộp hỏng) — bước khác luôn null. */
  lastDevComment: string | null;
  /** Bước tự thêm việc đang đứng (ai:cho-nguoi / ai:cho-buoc-agent): tên + ai làm — chip "Chờ Bình — Người test tay". */
  step: PointerStepInfo | null;
  /** Trạng thái việc / subtask (giai đoạn — lib/work-stage-model.ts). */
  status: string | null;
  /** Còn repo đã gộp chưa phát hành ("Chờ phát hành") / mọi repo đã phát hành ("Đã phát hành"). Subtask luôn false. */
  releasePending: boolean;
  released: boolean;
}

/** Trạng thái việc + tình trạng phát hành (lần gộp work_item_merge — chỉ work item). */
async function stageFacts(ref: TaskRef): Promise<Pick<AiPipelineInfo, "status" | "releasePending" | "released">> {
  if (ref.kind === "subtask") {
    const row = await db.subtask.findUnique({ where: { id: ref.id }, select: { status: true } });
    return { status: row?.status ?? null, releasePending: false, released: false };
  }
  const row = await db.workItem.findUnique({ where: { id: ref.id }, select: { status: true, merges: { select: { releasedAt: true } } } });
  return { status: row?.status ?? null, ...releaseFlags(row?.merges ?? []) };
}

/** Bước tự thêm của việc ở 2 trạng thái chung (quy trình hiệu lực + con trỏ). */
async function pointerStepInfo(ref: TaskRef): Promise<PointerStepInfo | null> {
  const [wf, pointer] = await Promise.all([workflowForRef(db, ref), readAiStep(db, ref)]);
  const step = wf.order.find((s) => s.id === pointer && s.kind !== "builtin");
  if (!step) return null;
  if (step.kind === "agent") return { title: step.title, role: step.doer.role ?? null };
  const person = await activePerson(step.doer.personId);
  return { title: step.title, doerName: person ? ((await userNames([person])).get(person) ?? ITEM_MANAGER_DOER) : ITEM_MANAGER_DOER };
}

/** Chip bước AI của việc / subtask: trạng thái + (đang code) bình luận Dev mới nhất. Xem được việc là xem được. */
export async function getAiPipeline(input: ReviewTarget): Promise<AiPipelineInfo> {
  const session = await requireAuth();
  const target = parseInput(refSchema, input);
  const { ref } = await loadTarget(session, target);
  const state = await readAiState(db, ref);
  if (!state) return { state, lastDevComment: null, step: null, status: null, releasePending: false, released: false };
  const [lastDev, step, facts] = await Promise.all([
    state === AI_STATES.CODING ? readLastDevComment(ref) : null,
    isPointerState(state) ? pointerStepInfo(ref) : null,
    stageFacts(ref),
  ]);
  return { state, lastDevComment: lastDev, step, ...facts };
}

/**
 * Dữ liệu khối "Duyệt code" của trang việc / panel subtask. null khi việc không ở bước có khối (codeBlockOf: chờ duyệt / đang gộp / đã
 * xong) — trừ ca gộp hỏng (đang code, bình luận Dev mới nhất là CẦN CẬP NHẬT NHÁNH): khối thông báo chưa gộp + lý do. Xem được việc là xem được khối; canApprove tính ở server (isCodeApprover — subtask: theo việc cha) — nút chỉ là gợi ý,
 * approveCode / requestCodeChanges kiểm lại. Subtask: bình luận của subtask, ảnh lấy từ việc cha (tệp subtask lưu vào việc cha).
 */
export async function getCodeReview(input: ReviewTarget): Promise<CodeReviewView | null> {
  const session = await requireAuth();
  const target = parseInput(refSchema, input);
  const { ref, item } = await loadTarget(session, target);
  // Poll mỗi 15 s từ mọi panel việc → bước 1 CHỈ đọc trạng thái AI; không ở bước có khối thì trả null, không đụng bình luận / tệp.
  const state = await readAiState(db, ref);
  const mergeConflict = state === AI_STATES.CODING ? mergeConflictOf(state, await readLastDevComment(ref)) : null;
  if (!isCodeBlockState(state) && !mergeConflict) return null;
  const [comments, attachments] = await Promise.all([
    // Chỉ bình luận của bot (parseCodeReview bỏ bình luận người).
    db.comment.findMany({
      where: { ...commentScope(ref), author: { agentTokens: { some: {} } } },
      orderBy: { createdAt: "asc" },
      select: { content: true, createdAt: true },
    }),
    db.attachment.findMany({ where: { workItemId: item.id, ...IMAGE_ATTACHMENTS.where }, select: IMAGE_ATTACHMENTS.select }),
  ]);
  const parsed = parseCodeReview(
    comments.map((c) => ({ text: htmlToText(c.content), html: c.content, authorIsBot: true, createdAt: c.createdAt })),
    attachments.map(({ uploadedBy, ...a }) => ({
      ...a,
      uploaderIsBot: uploadedBy.agentTokens.length > 0,
      uploaderRoles: uploadedBy.agentRoleProfiles.map((p) => p.role),
    })),
  );
  return {
    ...parsed,
    state: mergeConflict ? AI_STATES.CODING : (state as CodeBlockState),
    canApprove: await isCodeApprover(session, item, subtaskIdOf(ref)),
    mergeConflict,
  };
}
