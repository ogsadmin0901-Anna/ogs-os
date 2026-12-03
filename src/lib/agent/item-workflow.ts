import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { editableRef, lockRef, logActivity, readAiState, resolveTaskRef } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { configuredStepsForRef, loadWorkflows, workflowForRef } from "@/lib/agent/workflow";
import { configuredOrder, legacyStepsRecord, type EffectiveWorkflow, type LegacyStepsRecord } from "@/lib/agent/workflow-model";
import { withDoerNames, type StepView } from "@/lib/agent/step-doers";
import {
  NO_WORKFLOW_CHOICE,
  WORKFLOW_CHOICE_SELECT,
  botPickDropsDoer,
  botPickDropsSafetyStep,
  botWorkflowPick,
  parseBotPickBody,
  pickWorkflowChoice,
  workflowActivityText,
  type ItemWorkflowChoice,
} from "@/lib/agent/workflow-choice-model";

// Quy trình của TỪNG việc (work item / subtask) — đọc / ghi 2 cột workflowId + workflowLocked (luật thuần: workflow-choice-model.ts).
// Bot: GET /api/agent/v1/workflows, PUT /api/agent/v1/tasks/KEY-12/workflow. Người: actions/agent-item-workflow.ts (panel việc).

type Tx = Prisma.TransactionClient;

/** Field lịch sử việc (task_activity | subtask_activity) — nhãn "Quy trình" ở work-item-activity.tsx. */
export const WORKFLOW_ACTIVITY_FIELD = "workflow";

export async function readWorkflowChoice(tx: Tx | typeof db, ref: TaskRef): Promise<ItemWorkflowChoice> {
  const row =
    ref.kind === "subtask"
      ? await tx.subtask.findUnique({ where: { id: ref.id }, select: WORKFLOW_CHOICE_SELECT })
      : await tx.workItem.findUnique({ where: { id: ref.id }, select: WORKFLOW_CHOICE_SELECT });
  return row ? pickWorkflowChoice(row) : NO_WORKFLOW_CHOICE;
}

/** Ghi 2 cột (người gọi đã kiểm quyền + khoá dòng). */
export async function writeWorkflowChoice(tx: Tx, ref: TaskRef, next: ItemWorkflowChoice): Promise<void> {
  if (ref.kind === "subtask") await tx.subtask.update({ where: { id: ref.id }, data: next, select: { id: true } });
  else await tx.workItem.update({ where: { id: ref.id }, data: next, select: { id: true } });
}

/** Tên quy trình theo id (null = không chọn). */
export async function workflowNameOf(tx: Tx | typeof db, id: string | null): Promise<string | null> {
  if (!id) return null;
  return (await tx.agentWorkflow.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
}

export interface AgentWorkflowOption {
  id: string;
  name: string;
  whenToUse: string;
  /** Bản 7 bước kiểu cũ (đã cấu hình, chưa gộp ô việc) — bộ chạy cũ đọc. */
  steps: LegacyStepsRecord;
  /** Mọi bước theo thứ tự (gồm bước tự thêm) + người làm — agent đọc khi chọn quy trình. */
  order: StepView[];
}

/** GET /workflows: quy trình chọn được (chưa lưu trữ), theo tên. */
export async function listWorkflowsForAgent(): Promise<AgentWorkflowOption[]> {
  const all = (await loadWorkflows()).filter((w) => !w.archived);
  return Promise.all(
    all.map(async (w) => ({ id: w.id, name: w.name, whenToUse: w.whenToUse, steps: legacyStepsRecord(w.steps), order: await withDoerNames(configuredOrder(w.steps)) })),
  );
}

export interface BotPickResult {
  workflowId: string | null;
  workflowLocked: boolean;
  /** Quy trình hiệu lực sau khi chọn (như `workflow` của GET /tasks/KEY-12). */
  workflow: EffectiveWorkflow;
}

/**
 * PUT /tasks/KEY-12/workflow (bot). Cùng cách tìm việc + quyền như /state (resolveTaskRef + editableRef). Người đã chọn quy trình, hoặc
 * việc đã tới Soát code (hoặc sau) → 409, không ghi gì. Có đổi → ghi cột + 1 dòng lịch sử việc (kèm lý do).
 */
export async function setWorkflowForAgent(session: AuthzSession, code: string, body: Record<string, unknown>): Promise<BotPickResult> {
  const parsed = parseBotPickBody(body);
  if (!parsed.ok) throw new AgentApiError(400, parsed.error);
  const { workflowId, reason } = parsed.value;
  const found = await resolveTaskRef(session, code);
  const { spaceId } = await editableRef(session, found);
  const ref: TaskRef = { ...found, spaceId };
  const botId = session.user.id;

  return db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const target = await tx.agentWorkflow.findUnique({ where: { id: workflowId }, select: { name: true, archived: true } });
    if (!target) throw new AgentApiError(404, `Không có quy trình "${workflowId}" — lấy danh sách ở GET /workflows`);
    if (target.archived) throw new AgentApiError(409, `Quy trình "${target.name}" đã lưu trữ — chọn quy trình khác`);
    const [choice, aiState] = await Promise.all([readWorkflowChoice(tx, ref), readAiState(tx, ref)]);
    const outcome = botWorkflowPick(choice, workflowId, aiState);
    if (outcome.kind === "denied") throw new AgentApiError(409, outcome.reason);
    if (outcome.kind === "set") {
      // Agent không tự bỏ Soát code / Người duyệt code đang bật — người chọn tay trên việc mới được.
      const current = await workflowForRef(tx, ref);
      const targetSteps = (await loadWorkflows(tx, { fresh: true })).find((w) => w.id === workflowId)?.steps;
      const dropped = targetSteps ? botPickDropsSafetyStep({ review: current.steps.review.enabled, approve: current.steps.approve.enabled }, targetSteps) : null;
      if (dropped) {
        const label = dropped === "review" ? "Soát code" : "Người duyệt code";
        throw new AgentApiError(409, `Quy trình "${target.name}" tắt bước ${label} — agent không tự chọn được, người chọn trên việc`);
      }
      // Không tự đổi người duyệt được chỉ định / bỏ bước người của quy trình hiện tại (vá bảo mật).
      const doerDropped = targetSteps ? botPickDropsDoer(await configuredStepsForRef(tx, ref), targetSteps) : null;
      if (doerDropped) {
        throw new AgentApiError(409, `Quy trình "${target.name}" đổi người làm bước "${doerDropped}" — agent không tự chọn được, người chọn trên việc`);
      }
    }
    if (outcome.kind === "set") {
      const before = await workflowNameOf(tx, choice.workflowId);
      await writeWorkflowChoice(tx, ref, { workflowId, workflowLocked: false });
      await logActivity(tx, ref, botId, WORKFLOW_ACTIVITY_FIELD, workflowActivityText(before, false), workflowActivityText(target.name, false, reason));
    }
    return { workflowId, workflowLocked: false, workflow: await workflowForRef(tx, ref) };
  });
}
