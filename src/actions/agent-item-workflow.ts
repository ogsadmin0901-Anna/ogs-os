"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { lockRef, logActivity, readAiState, readAiStep } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { refOfTarget, type AgentItemTarget } from "@/lib/agent/item-target";
import { WORKFLOW_ACTIVITY_FIELD, readWorkflowChoice, workflowNameOf, writeWorkflowChoice } from "@/lib/agent/item-workflow";
import { loadWorkflows, workflowForRef } from "@/lib/agent/workflow";
import { isPointerState } from "@/lib/agent/workflow-flow-model";
import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { stuckFromOf } from "@/lib/agent/tasks";
import { workflowTypeOf } from "@/lib/agent/workflow-model";
import {
  AGENT_PICKS,
  AGENT_PICKS_LABEL,
  humanChoiceToColumns,
  humanPickBlock,
  resolveItemWorkflow,
  unlockedDisplay,
  workflowActivityText,
  type ItemWorkflowChoice,
} from "@/lib/agent/workflow-choice-model";

// Ô "Quy trình" trên panel việc + panel subtask (components/spaces/agent-workflow-field.tsx). Xem được việc → thấy; sửa = quyền sửa việc
// như các ô khác. Chọn 1 quy trình = khoá (agent không đổi nữa); "Để agent chọn" = bỏ khoá + xoá lựa chọn (về mặc định của loại việc,
// agent chọn lại được trước bước Soát code). Luật: lib/agent/workflow-choice-model.ts.

export interface ItemWorkflowOption {
  value: string;
  label: string;
}

export interface ItemWorkflowView {
  /** Quy trình người đã chọn (khoá); "" = chưa khoá (ô hiện `display`). */
  value: string;
  /** Chữ trên ô khi chưa khoá — vd "Bug gấp · Agent PO chọn" / "Để agent chọn · đang theo Tính năng lớn". */
  display: string;
  options: ItemWorkflowOption[];
}

/** Tên người đổi quy trình gần nhất (lịch sử việc) — để hiện "· <tên> chọn" khi agent đã chọn. */
async function lastChangedBy(ref: TaskRef): Promise<string | null> {
  const select = { user: { select: { name: true } } } as const;
  const orderBy = { createdAt: "desc" } as const;
  const row =
    ref.kind === "subtask"
      ? await db.subtaskActivity.findFirst({ where: { subtaskId: ref.id, field: WORKFLOW_ACTIVITY_FIELD }, orderBy, select })
      : await db.taskActivity.findFirst({ where: { workItemId: ref.id, field: WORKFLOW_ACTIVITY_FIELD }, orderBy, select });
  return row?.user.name ?? null;
}

async function typeNameOf(ref: TaskRef): Promise<string | null> {
  if (ref.kind === "subtask") return null;
  return (await db.workItem.findUnique({ where: { id: ref.id }, select: { workItemType: { select: { name: true } } } }))?.workItemType?.name ?? null;
}

async function viewOf(ref: TaskRef, choice: ItemWorkflowChoice): Promise<ItemWorkflowView> {
  const [workflows, typeName] = await Promise.all([loadWorkflows(), typeNameOf(ref)]);
  const resolved = resolveItemWorkflow(workflows, workflowTypeOf(typeName, ref.kind === "subtask"), choice);
  const locked = resolved.source === "locked";
  const chosenBy = resolved.source === "agent" ? await lastChangedBy(ref) : null;
  // Quy trình đã lưu trữ chỉ hiện khi việc đang khoá vào nó.
  const visible = workflows.filter((w) => !w.archived || (locked && w.id === resolved.workflow?.id));
  return {
    value: locked && resolved.workflow ? resolved.workflow.id : "",
    display: unlockedDisplay(resolved, chosenBy),
    options: [
      { value: AGENT_PICKS, label: AGENT_PICKS_LABEL },
      ...visible.map((w) => ({ value: w.id, label: w.archived ? `${w.name} (đã lưu trữ)` : w.name })),
    ],
  };
}

export async function getItemWorkflow(target: AgentItemTarget): Promise<ItemWorkflowView> {
  const session = await requireAuth();
  const ref = await refOfTarget(session, target, "read");
  return viewOf(ref, await readWorkflowChoice(db, ref));
}

/** Người chọn: "auto" (Để agent chọn) | id quy trình (khoá). Có đổi → ghi lịch sử việc. */
export async function setItemWorkflow(target: AgentItemTarget, value: unknown): Promise<ItemWorkflowView> {
  const session = await requireAuth();
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,30}$/.test(value)) throw new ActionError("Lựa chọn không hợp lệ");
  const ref = await refOfTarget(session, target, "edit");
  const next = humanChoiceToColumns(value);

  const saved = await db.$transaction(async (tx) => {
    if (next.workflowId) {
      const w = await tx.agentWorkflow.findUnique({ where: { id: next.workflowId }, select: { archived: true } });
      if (!w) throw new ActionError("Không tìm thấy quy trình — tải lại trang");
      if (w.archived) throw new ActionError("Quy trình đã lưu trữ — chọn quy trình khác");
    }
    await lockRef(tx, ref);
    const before = await readWorkflowChoice(tx, ref);
    if (before.workflowId === next.workflowId && before.workflowLocked === next.workflowLocked) return before;
    // Đang ở bước tự thêm / chờ duyệt code / đang gộp → chặn đổi quy trình (workflow-choice-model.ts humanPickBlock).
    // "Cần người": xét bước lúc kẹt (lịch sử) — kẹt từ chờ duyệt code / bước tự thêm thì cũng chặn.
    const state = await readAiState(tx, ref);
    const stuckFrom = state === AI_STATES.NEEDS_HUMAN ? await stuckFromOf(tx, ref) : null;
    const guarded = (s: AiState | null | undefined) => isPointerState(s ?? null) || s === AI_STATES.CODE_REVIEW || s === AI_STATES.MERGING;
    if (guarded(state) || guarded(stuckFrom)) {
      const [wf, pointer] = await Promise.all([workflowForRef(tx, ref), readAiStep(tx, ref)]);
      const blocked = humanPickBlock(state, wf.order.find((s) => s.id === pointer)?.title ?? null, stuckFrom ?? null);
      if (blocked) throw new ActionError(blocked);
    }
    const [beforeName, afterName] = await Promise.all([workflowNameOf(tx, before.workflowId), workflowNameOf(tx, next.workflowId)]);
    await writeWorkflowChoice(tx, ref, next);
    await logActivity(
      tx,
      ref,
      session.user.id,
      WORKFLOW_ACTIVITY_FIELD,
      workflowActivityText(beforeName, before.workflowLocked),
      workflowActivityText(afterName, next.workflowLocked),
    );
    return next;
  });
  return viewOf(ref, saved);
}
