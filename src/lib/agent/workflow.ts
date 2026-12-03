import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { NO_CHECKS, RUN_CHECKS_SELECT, pickRunChecks, type RunChecks } from "@/lib/agent/run-checks-model";
import { isDevRole, directRoleOf } from "@/lib/agent/direct-work-model";
import { effectiveWorkflow, readStoredSteps, workflowTypeOf, type EffectiveWorkflow, type WorkflowStepKey, type WorkflowSteps } from "@/lib/agent/workflow-model";
import {
  NO_WORKFLOW_CHOICE,
  WORKFLOW_CHOICE_SELECT,
  identityOf,
  pickWorkflowChoice,
  readDefaultFor,
  resolveItemWorkflow,
  stepsOfResolved,
  type ItemWorkflowChoice,
  type NamedWorkflow,
} from "@/lib/agent/workflow-choice-model";

// Quy trình agent có tên — phần đọc DB (luật thuần: workflow-model.ts + workflow-choice-model.ts). Bảng agent_workflow vài dòng → đọc
// cả bảng, nhớ 5 giây (/pending long-poll 2 giây / lần / bot); lưu trên OS thì xoá bộ nhớ ngay (actions/agent-workflow.ts).

type Db = typeof db | Prisma.TransactionClient;

const CACHE_MS = 5_000;
let cache: { at: number; rows: NamedWorkflow[] } | null = null;

export function invalidateWorkflowCache(): void {
  cache = null;
}

export const NAMED_WORKFLOW_SELECT = { id: true, name: true, whenToUse: true, defaultFor: true, archived: true, steps: true } as const;

export function toNamedWorkflow(r: Prisma.AgentWorkflowGetPayload<{ select: typeof NAMED_WORKFLOW_SELECT }>): NamedWorkflow {
  return { id: r.id, name: r.name, whenToUse: r.whenToUse, defaultFor: readDefaultFor(r.defaultFor), archived: r.archived, steps: readStoredSteps(r.steps) };
}

/** Mọi quy trình có tên (kể cả đã lưu trữ — việc đã chọn vẫn chạy theo), xếp theo tên. `fresh` = bỏ qua bộ nhớ 5 giây (màn sửa). */
export async function loadWorkflows(client: Db = db, opts: { fresh?: boolean } = {}): Promise<NamedWorkflow[]> {
  if (!opts.fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.rows;
  const rows = (await client.agentWorkflow.findMany({ orderBy: { name: "asc" }, select: NAMED_WORKFLOW_SELECT })).map(toNamedWorkflow);
  cache = { at: Date.now(), rows };
  return rows;
}

export interface WorkflowItem {
  typeName: string | null;
  isSubtask: boolean;
  labels: readonly string[];
  checks: RunChecks;
  choice: ItemWorkflowChoice;
}

/** Quy trình hiệu lực của 1 việc (đã có sẵn dữ liệu việc). */
export function workflowOfItem(workflows: readonly NamedWorkflow[], item: WorkflowItem): EffectiveWorkflow {
  const type = workflowTypeOf(item.typeName, item.isSubtask);
  const resolved = resolveItemWorkflow(workflows, type, item.choice);
  return effectiveWorkflow(type, stepsOfResolved(resolved), { labels: item.labels, checks: item.checks }, identityOf(resolved));
}

/** Các bước đã cấu hình của quy trình áp cho việc (chưa gộp ô UI/UX / Tester từng việc) — /pending. */
export function configuredStepsOfItem(workflows: readonly NamedWorkflow[], typeName: string | null, isSubtask: boolean, choice: ItemWorkflowChoice): WorkflowSteps {
  return stepsOfResolved(resolveItemWorkflow(workflows, workflowTypeOf(typeName, isSubtask), choice));
}

/** Dữ liệu việc `ref` để tính quy trình: loại việc, nhãn, 4 ô bỏ qua kiểm, quy trình đã chọn. */
async function workflowItemOf(client: Db, ref: TaskRef): Promise<WorkflowItem> {
  if (ref.kind === "subtask") {
    const sub = await client.subtask.findUnique({ where: { id: ref.id }, select: { ...RUN_CHECKS_SELECT, ...WORKFLOW_CHOICE_SELECT } });
    return {
      typeName: null,
      isSubtask: true,
      labels: [],
      checks: sub ? pickRunChecks(sub) : NO_CHECKS,
      choice: sub ? pickWorkflowChoice(sub) : NO_WORKFLOW_CHOICE,
    };
  }
  const row = await client.workItem.findUnique({
    where: { id: ref.id },
    select: { ...RUN_CHECKS_SELECT, ...WORKFLOW_CHOICE_SELECT, workItemType: { select: { name: true } }, labels: { select: { name: true } } },
  });
  return {
    typeName: row?.workItemType?.name ?? null,
    isSubtask: false,
    labels: row?.labels.map((l) => l.name) ?? [],
    checks: row ? pickRunChecks(row) : NO_CHECKS,
    choice: row ? pickWorkflowChoice(row) : NO_WORKFLOW_CHOICE,
  };
}

/** Quy trình hiệu lực của việc `ref` — đọc loại việc, nhãn, 4 ô bỏ qua kiểm, quy trình đã chọn (trong transaction đã khoá dòng nếu có). */
export async function workflowForRef(client: Db, ref: TaskRef): Promise<EffectiveWorkflow> {
  const [workflows, item] = await Promise.all([loadWorkflows(client), workflowItemOf(client, ref)]);
  return workflowOfItem(workflows, item);
}

/** Các bước ĐÃ CẤU HÌNH (chưa gộp ô việc, có người làm) của quy trình áp cho việc `ref`. */
export async function configuredStepsForRef(client: Db, ref: TaskRef): Promise<WorkflowSteps> {
  const [workflows, item] = await Promise.all([loadWorkflows(client), workflowItemOf(client, ref)]);
  return configuredStepsOfItem(workflows, item.typeName, item.isSubtask, item.choice);
}

/**
 * Bước mà người được giao (`assignee`, username) làm khi nhận việc chưa vào dây chuyền: bot Dev → code (luồng 2), bot PO → spec. Người /
 * bot khác → null (không lọc). Theo hồ sơ vai báo gần nhất.
 */
export async function unstartedStepOf(assigneeId: string | undefined): Promise<WorkflowStepKey | null> {
  if (!assigneeId) return null;
  const profile = await db.agentRoleProfile.findFirst({ where: { userId: assigneeId }, orderBy: { reportedAt: "desc" }, select: { role: true } });
  if (isDevRole(profile?.role)) return "code";
  return directRoleOf(profile?.role) === "pm" ? "spec" : null;
}
