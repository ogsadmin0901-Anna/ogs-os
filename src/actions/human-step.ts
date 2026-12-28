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
import { htmlToText } from "@/lib/agent/markdown";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { lockRef, logActivity, readAiState, readAiStep, taskCodeOf, writeAiState, writeAiStep } from "@/lib/agent/task-ref";
import { commentScope, type TaskRef } from "@/lib/agent/task-ref-model";
import { isHumanStepActor } from "@/lib/agent/code-review";
import { parseCodeReview, type ReviewTarget } from "@/lib/agent/code-review-view";
import { activePerson, userNames } from "@/lib/agent/step-doers";
import { notifyAfterTransition, settleAiDone } from "@/lib/agent/tasks";
import { workflowForRef } from "@/lib/agent/workflow";
import { ITEM_MANAGER_DOER, effectiveBuiltin } from "@/lib/agent/workflow-model";
import { nextTarget } from "@/lib/agent/workflow-flow-model";
import { HUMAN_STEP_NOTE_MAX, humanStepDoneComment, humanStepReturnComment, type HumanStepReturnTo, type HumanStepView } from "@/lib/agent/human-step-model";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// Bước NGƯỜI tự thêm của quy trình (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 8) — khung trên panel việc /
// subtask (components/spaces/work-item-human-step.tsx). Việc ở ai:cho-nguoi + con trỏ ai_step = id bước. CHỈ người bấm: người được chỉ
// định (còn làm việc) hoặc — để trống / người đó đã khoá — nhóm "người phụ trách việc" như luật Duyệt code; admin hệ thống luôn được;
// bot không bao giờ (lib/agent/code-review.ts isHumanStepActor).
//  - Xong (ghi chú tuỳ chọn) → bước kế theo quy trình (bước tự thêm kế, hoặc Xong) + bình luận "✅ <bước> — xong (<người>)".
//  - Trả lại (ghi chú bắt buộc) → Dev sửa code (ai:dang-code — chỉ khi quy trình bật Code) hoặc PO sửa lại yêu cầu (ai:dev-cho-tra-loi:
//    bộ chạy PO đọc ghi chú người mới nhất, sửa yêu cầu rồi giao lại Dev).
// Khoá dòng + so con trỏ (2 người bấm cùng lúc / quy trình vừa đổi → người sau nhận lỗi).

const NOT_WAITING = "Việc không còn ở bước này — tải lại trang";
const AI_STATE_FIELD = "aiState";

const idSchema = z.string().trim().min(1).max(40);
const stepSchema = z.string().regex(/^c_[a-z0-9]{4,8}$/, "Bước không hợp lệ — tải lại trang");
const noteMax = `Ghi chú tối đa ${HUMAN_STEP_NOTE_MAX} ký tự`;
function targetSchema<E extends z.ZodRawShape>(extra: E) {
  return z.union([z.strictObject({ workItemId: idSchema, ...extra }), z.strictObject({ subtaskId: idSchema, ...extra })]);
}
const refSchema = targetSchema({});
const completeSchema = targetSchema({ step: stepSchema, note: z.string().trim().max(HUMAN_STEP_NOTE_MAX, noteMax).nullish() });
const returnSchema = targetSchema({
  step: stepSchema,
  to: z.enum(["dev", "po"]),
  note: z.string().trim().min(1, "Ghi rõ cần sửa gì").max(HUMAN_STEP_NOTE_MAX, noteMax),
});

/** Việc đã kiểm xem được: TaskRef + việc cha (với subtask) / chính việc — luật "ai bấm được" tính trên work item này. */
async function loadTarget(session: AuthzSession, target: ReviewTarget): Promise<{ ref: TaskRef; item: AccessibleWorkItem }> {
  if ("subtaskId" in target) {
    const { subtask, workItem } = await assertSubtaskAccess(session, target.subtaskId, "read");
    return { ref: { kind: "subtask", id: subtask.id, parentId: workItem.id, spaceId: workItem.spaceId }, item: workItem };
  }
  const item = await assertWorkItemAccess(session, target.workItemId, "read");
  return { ref: { kind: "workItem", id: item.id, spaceId: item.spaceId }, item };
}

const subtaskIdOf = (ref: TaskRef): string | undefined => (ref.kind === "subtask" ? ref.id : undefined);

/** Bước người việc đang đứng (quy trình hiệu lực + con trỏ). null = việc không ở bước người / bước không còn. */
async function currentHumanStep(ref: TaskRef) {
  const [state, pointer, wf] = await Promise.all([readAiState(db, ref), readAiStep(db, ref), workflowForRef(db, ref)]);
  if (state !== AI_STATES.HUMAN_STEP) return null;
  const step = wf.order.find((s) => s.id === pointer && s.kind === "human");
  return step ? { step, wf } : null;
}

/** Lúc việc vào bước (dòng lịch sử "aiStep" mới nhất). */
async function stepSince(ref: TaskRef): Promise<Date | null> {
  const args = { where: { field: "aiStep" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } } as const;
  const row =
    ref.kind === "subtask"
      ? await db.subtaskActivity.findFirst({ ...args, where: { ...args.where, subtaskId: ref.id } })
      : await db.taskActivity.findFirst({ ...args, where: { ...args.where, workItemId: ref.id } });
  return row?.createdAt ?? null;
}

/** Link PR bot đã ghi trên việc (như khối Duyệt code). */
async function prsOf(ref: TaskRef): Promise<HumanStepView["prs"]> {
  const comments = await db.comment.findMany({
    where: { ...commentScope(ref), author: { agentTokens: { some: {} } } },
    orderBy: { createdAt: "asc" },
    select: { content: true, createdAt: true },
  });
  return parseCodeReview(comments.map((c) => ({ text: htmlToText(c.content), html: c.content, authorIsBot: true, createdAt: c.createdAt })), []).prs;
}

/** Khung "Bước: <tên> — chờ <người>" của panel việc / subtask. null = việc không ở bước người tự thêm. */
export async function getHumanStep(input: ReviewTarget): Promise<HumanStepView | null> {
  const session = await requireAuth();
  const target = parseInput(refSchema, input);
  const { ref, item } = await loadTarget(session, target);
  const found = await currentHumanStep(ref);
  if (!found) return null;
  const { step, wf } = found;
  const personId = step.doer.personId ?? null;
  const [active, since, canAct, prs] = await Promise.all([
    activePerson(personId),
    stepSince(ref),
    isHumanStepActor(session, item, personId, subtaskIdOf(ref)),
    prsOf(ref),
  ]);
  const names = await userNames([active]);
  return {
    stepId: step.id,
    title: step.title,
    instructions: step.instructions,
    doerName: active ? (names.get(active) ?? ITEM_MANAGER_DOER) : ITEM_MANAGER_DOER,
    designatedUnavailable: personId !== null && active === null,
    since: since?.toISOString() ?? null,
    canAct,
    canReturnToDev: effectiveBuiltin(wf, "code").enabled,
    prs,
  };
}

interface Move {
  to: AiState;
  nextPointer: string | null;
  comment: string;
}

/**
 * Khoá dòng, kiểm việc vẫn ở đúng bước người `stepId`, tính đích (`plan`, trong transaction), ghi con trỏ + trạng thái + bình luận
 * NGƯỜI + lịch sử; sang Xong → việc Xong (settleAiDone). Sau khi lưu: thông báo bước chờ người kế tiếp (nếu có).
 */
async function moveFromHumanStep(
  session: AuthzSession,
  ref: TaskRef,
  stepId: string,
  plan: (tx: Prisma.TransactionClient, title: string) => Promise<Move>,
): Promise<AiState> {
  const to = await db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const [current, pointer] = await Promise.all([readAiState(tx, ref), readAiStep(tx, ref)]);
    if (current !== AI_STATES.HUMAN_STEP || pointer !== stepId) throw new ActionError(NOT_WAITING);
    const wf = await workflowForRef(tx, ref);
    const step = wf.order.find((s) => s.id === stepId && s.kind === "human");
    if (!step) throw new ActionError("Bước này không còn trong quy trình — tải lại trang");
    const move = await plan(tx, step.title);
    await writeAiStep(tx, ref, session.user.id, pointer, move.nextPointer);
    await writeAiState(tx, ref, move.to);
    await tx.comment.create({ data: { ...commentScope(ref), authorId: session.user.id, content: plainTextToHtml(move.comment) }, select: { id: true } });
    await logActivity(tx, ref, session.user.id, AI_STATE_FIELD, current, move.to);
    if (move.to === AI_STATES.DONE) await settleAiDone(tx, ref, session.user.id);
    return move.to;
  });
  // OGS-326: việc tạo từ góp ý vừa Xong → luồng trả lời góp ý + báo người gửi.
  if (ref.kind === "workItem" && to === AI_STATES.DONE) await syncFeedbackThreadForWorkItems([ref.id], session.user.id);
  await notifyAfterTransition(ref, session.user.id, await taskCodeOf(ref), AI_STATES.HUMAN_STEP, to);
  if (ref.spaceId) revalidatePath(`/spaces/${ref.spaceId}`, "layout");
  return to;
}

/** Người được bấm (người được chỉ định / người phụ trách việc / admin) — không thì ActionError "Chỉ <tên> (hoặc admin) bấm được". */
async function assertActor(session: AuthzSession, ref: TaskRef, item: AccessibleWorkItem, stepId: string): Promise<void> {
  const found = await currentHumanStep(ref);
  if (!found || found.step.id !== stepId) throw new ActionError(NOT_WAITING);
  const personId = found.step.doer.personId ?? null;
  if (await isHumanStepActor(session, item, personId, subtaskIdOf(ref))) return;
  const active = await activePerson(personId);
  const name = active ? ((await userNames([active])).get(active) ?? ITEM_MANAGER_DOER) : ITEM_MANAGER_DOER.toLowerCase();
  throw new ActionError(`Chỉ ${name} (hoặc admin) bấm được`);
}

/** Xong: việc sang bước kế theo quy trình (bước tự thêm kế, hoặc Xong). */
export async function completeHumanStep(input: ReviewTarget & { step: string; note?: string | null }): Promise<void> {
  const session = await requireAuth();
  const { step, note, ...target } = parseInput(completeSchema, input);
  const { ref, item } = await loadTarget(session, target);
  await assertActor(session, ref, item, step);
  const actor = session.user.name ?? "người làm";
  await moveFromHumanStep(session, ref, step, async (tx, title) => {
    const wf = await workflowForRef(tx, ref);
    const next = nextTarget(wf, step);
    if (!next) throw new ActionError("Bước này không còn trong quy trình — tải lại trang");
    const nextPointer = next.step && (next.state === AI_STATES.HUMAN_STEP || next.state === AI_STATES.AGENT_STEP) ? next.step.id : null;
    return { to: next.state, nextPointer, comment: humanStepDoneComment(title, actor, note ?? null) };
  });
}

/** Trả lại: Dev sửa code (ai:dang-code) hoặc PO sửa lại yêu cầu (ai:dev-cho-tra-loi) + góp ý bắt buộc. */
export async function returnHumanStep(input: ReviewTarget & { step: string; to: HumanStepReturnTo; note: string }): Promise<void> {
  const session = await requireAuth();
  const { step, to, note, ...target } = parseInput(returnSchema, input);
  const { ref, item } = await loadTarget(session, target);
  await assertActor(session, ref, item, step);
  await moveFromHumanStep(session, ref, step, async (tx, title) => {
    if (to === "dev" && !effectiveBuiltin(await workflowForRef(tx, ref), "code").enabled) {
      throw new ActionError("Quy trình của việc không có bước Code — chọn “PO sửa lại yêu cầu”");
    }
    return { to: to === "dev" ? AI_STATES.CODING : AI_STATES.DEV_BLOCKED, nextPointer: null, comment: humanStepReturnComment(title, to, note) };
  });
}
