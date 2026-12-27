import "server-only";
import type { Prisma } from "@prisma/client";
import { AI_STATES, currentAiState, isAiState, type AiState } from "@/lib/agent/pipeline";
import { RUN_CHECKS_SELECT, pickRunChecks } from "@/lib/agent/run-checks-model";
import { lockRef, logActivity, readAiState, readAiStep, taskCodeOf, writeAiState, writeAiStep } from "@/lib/agent/task-ref";
import { commentScope, type TaskRef } from "@/lib/agent/task-ref-model";
import { notifyAfterTransition, notifyHumanStepOf, settleAiDone } from "@/lib/agent/tasks";
import { workflowOfItem, type WorkflowItem } from "@/lib/agent/workflow";
import { WORKFLOW_CHOICE_SELECT, pickWorkflowChoice, type NamedWorkflow } from "@/lib/agent/workflow-choice-model";
import { droppedCustomSteps, stepTitleOf, type WorkflowSteps } from "@/lib/agent/workflow-model";
import { POINTER_STATES, isPointerState, relocateTarget } from "@/lib/agent/workflow-flow-model";
import { plainTextToHtml } from "@/lib/plain-html";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// Quy trình bị sửa khi có việc đang đứng ở bước tự thêm (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 3.4):
// xoá / tắt bước tự thêm → CÙNG transaction lưu quy trình, đẩy các việc đó sang bước kế tính theo thứ tự BẢN CŨ (bước đầu tiên còn bật
// ở bản mới; hết → Xong) + bình luận "🤖 AI · Quy trình đổi — bỏ bước X". Đổi người làm bước người → báo lại người mới. Luật thuần:
// workflow-flow-model.ts relocateTarget.

type Tx = Prisma.TransactionClient;

export interface MovedItem {
  ref: TaskRef;
  from: AiState;
  to: AiState;
}

const AI_STATE_FIELD = "aiState";

interface Candidate {
  ref: TaskRef;
  pointer: string;
  item: WorkflowItem;
}

/** Việc (work item + subtask) đang ở 2 trạng thái chung với con trỏ thuộc `stepIds`. */
async function candidatesAt(tx: Tx, stepIds: readonly string[], states: readonly AiState[]): Promise<Candidate[]> {
  const ids = [...stepIds];
  const [items, subs] = await Promise.all([
    tx.workItem.findMany({
      where: { aiStep: { in: ids }, labels: { some: { name: { in: [...states] } } } },
      select: { id: true, spaceId: true, aiStep: true, ...RUN_CHECKS_SELECT, ...WORKFLOW_CHOICE_SELECT, workItemType: { select: { name: true } }, labels: { select: { name: true } } },
    }),
    tx.subtask.findMany({
      where: { aiStep: { in: ids }, aiState: { in: [...states] } },
      select: { id: true, workItemId: true, aiStep: true, ...RUN_CHECKS_SELECT, ...WORKFLOW_CHOICE_SELECT, workItem: { select: { spaceId: true } } },
    }),
  ]);
  return [
    ...items.flatMap((r): Candidate[] =>
      r.aiStep && isPointerState(currentAiState(r.labels.map((l) => l.name)))
        ? [{
            ref: { kind: "workItem", id: r.id, spaceId: r.spaceId },
            pointer: r.aiStep,
            item: { typeName: r.workItemType?.name ?? null, isSubtask: false, labels: r.labels.map((l) => l.name), checks: pickRunChecks(r), choice: pickWorkflowChoice(r) },
          }]
        : [],
    ),
    ...subs.flatMap((r): Candidate[] =>
      r.aiStep
        ? [{
            ref: { kind: "subtask", id: r.id, parentId: r.workItemId, spaceId: r.workItem.spaceId },
            pointer: r.aiStep,
            item: { typeName: null, isSubtask: true, labels: [], checks: pickRunChecks(r), choice: pickWorkflowChoice(r) },
          }]
        : [],
    ),
  ];
}

/**
 * Bản `next` của quy trình `prev` xoá / tắt bước tự thêm còn việc đứng ở đó → đẩy việc sang bước kế (cùng transaction với lần lưu).
 * `before` = mọi quy trình TRƯỚC khi lưu (để biết việc nào đang theo quy trình này). Trả việc đã đẩy (để báo sau khi lưu).
 */
export async function relocateDroppedSteps(tx: Tx, before: readonly NamedWorkflow[], prev: NamedWorkflow, next: WorkflowSteps, userId: string): Promise<MovedItem[]> {
  const dropped = droppedCustomSteps(prev.steps, next);
  if (dropped.length === 0) return [];
  const after = before.map((w) => (w.id === prev.id ? { ...w, steps: next } : w));
  const moved: MovedItem[] = [];
  for (const c of await candidatesAt(tx, dropped.map((d) => d.id), POINTER_STATES)) {
    const oldWf = workflowOfItem(before, c.item);
    if (oldWf.id !== prev.id) continue;
    await lockRef(tx, c.ref);
    const [state, pointer] = await Promise.all([readAiState(tx, c.ref), readAiStep(tx, c.ref)]);
    if (!state || !isPointerState(state) || pointer !== c.pointer) continue;
    const target = relocateTarget(oldWf, workflowOfItem(after, c.item), pointer);
    const nextPointer = target.step && isPointerState(target.state) ? target.step.id : null;
    const title = stepTitleOf(dropped.find((d) => d.id === pointer) ?? { id: pointer, enabled: false, instructions: "" });
    await writeAiStep(tx, c.ref, userId, pointer, nextPointer);
    await writeAiState(tx, c.ref, target.state);
    await tx.comment.create({
      data: { ...commentScope(c.ref), authorId: userId, content: plainTextToHtml(`🤖 AI · Quy trình đổi — bỏ bước "${title}"`) },
      select: { id: true },
    });
    await logActivity(tx, c.ref, userId, AI_STATE_FIELD, state, target.state);
    if (target.state === AI_STATES.DONE) await settleAiDone(tx, c.ref, userId);
    moved.push({ ref: c.ref, from: state, to: target.state });
  }
  return moved;
}

/** Việc đang chờ ở các bước NGƯỜI `stepIds` của quy trình `workflowId` (bản mới `workflows`) — để báo lại người làm mới. */
export async function waitingAtSteps(tx: Tx, workflows: readonly NamedWorkflow[], workflowId: string, stepIds: readonly string[]): Promise<TaskRef[]> {
  const found = await candidatesAt(tx, stepIds, [AI_STATES.HUMAN_STEP]);
  return found.filter((c) => workflowOfItem(workflows, c.item).id === workflowId).map((c) => c.ref);
}

const targetOf = (ref: TaskRef) => (ref.kind === "subtask" ? { workItemId: ref.parentId, subtaskId: ref.id } : { workItemId: ref.id });

/** Sau khi lưu: báo bước chờ người mà việc vừa bị đẩy vào + báo lại người làm mới của bước người đổi người làm. Lỗi chỉ ghi log. */
export async function notifyMovedItems(moved: readonly MovedItem[], renotify: readonly TaskRef[], actorId: string): Promise<void> {
  // OGS-326: việc tạo từ góp ý bị đẩy sang Xong → luồng trả lời góp ý + báo người gửi.
  await syncFeedbackThreadForWorkItems(moved.filter((m) => m.ref.kind === "workItem" && m.to === AI_STATES.DONE).map((m) => m.ref.id), actorId);
  for (const m of moved) {
    if (isAiState(m.to)) await notifyAfterTransition(m.ref, actorId, await taskCodeOf(m.ref), m.from, m.to);
  }
  for (const ref of renotify) {
    if (moved.some((m) => m.ref.id === ref.id)) continue;
    await notifyHumanStepOf(ref, targetOf(ref), actorId, await taskCodeOf(ref));
  }
}
