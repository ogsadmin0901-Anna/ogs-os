import "server-only";
import { db } from "@/lib/db";
import { isSystemAdmin, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { taskUrl } from "@/lib/agent/message-format";
import { AI_LABEL_PREFIX, AI_STATE_LIST, AI_STATES, currentAiState, isAiState, type AiState } from "@/lib/agent/pipeline";
import { OFFLINE_AFTER_MS, STATE_PLAIN, stateSince } from "@/lib/agent/live-model";
import { loadWorkflows } from "@/lib/agent/workflow";
import { isCheckRole, readStoredSteps, stepsSummary, workflowTypeOf, type WorkflowSteps } from "@/lib/agent/workflow-model";
import { averageStepDurations, stepIdOf, type StepHistoryRow } from "@/lib/agent/workflow-flow-model";
import { loadDoerDirectory, userNames } from "@/lib/agent/step-doers";
import {
  WORKFLOW_CHOICE_SELECT,
  defaultOwners,
  pickWorkflowChoice,
  resolveItemWorkflow,
  type ItemWorkflowChoice,
  type NamedWorkflow,
} from "@/lib/agent/workflow-choice-model";
import type { DoerOptionsView, WorkflowBoardView, WorkflowItemView, WorkflowListView, WorkflowStepLive, WorkflowSummaryView } from "@/lib/agent/workflow-view";

// Nạp màn "Quy trình": danh sách quy trình có tên (số việc đang chạy theo từng quy trình) và sơ đồ 1 quy trình (việc đang ở từng bước +
// agent đang làm, thời gian trung bình ở bước từ lịch sử aiState 30 ngày, lịch sử lưu). Việc: CHỈ việc người xem đọc được
// (readableWorkItemWhere — subtask theo việc cha), như màn Agent đang làm gì (lib/agent/live-board.ts). Việc thuộc quy trình nào = quy
// trình HIỆU LỰC của việc (workflow-choice-model.ts resolveItemWorkflow).

const ITEM_LIMIT = 400;
/** Việc hiện ở mỗi bước (bấm số việc → danh sách). */
const ITEMS_PER_STEP = 40;
const HISTORY_LIMIT = 30;
const DURATION_WINDOW_MS = 30 * 24 * 60 * 60_000;
const DURATION_ROWS_MAX = 5000;

const OPEN_AI_STATES = AI_STATE_LIST.filter((s) => s !== AI_STATES.DONE);
const aiActivity = { where: { field: "aiState" }, orderBy: { createdAt: "desc" }, take: 1, select: { newValue: true, createdAt: true } } as const;

interface FlatItem {
  code: string;
  title: string;
  href: string | null;
  state: AiState;
  /** Con trỏ bước tự thêm (ai:cho-buoc-agent / ai:cho-nguoi). */
  pointer: string | null;
  since: Date;
  /** Quy trình hiệu lực (null = dựng sẵn). */
  workflowId: string | null;
}

const codeOf = (key: string | null | undefined, n: number | null | undefined) => (key && n != null ? `${key}-${n}` : null);

function effectiveIdOf(workflows: readonly NamedWorkflow[], typeName: string | null, isSubtask: boolean, choice: ItemWorkflowChoice): string | null {
  return resolveItemWorkflow(workflows, workflowTypeOf(typeName, isSubtask), choice).workflow?.id ?? null;
}

/** Việc (work item + subtask) đang trong dây chuyền AI, chưa Xong, kèm quy trình hiệu lực. */
async function loadOpenItems(session: AuthzSession, workflows: readonly NamedWorkflow[]): Promise<FlatItem[]> {
  const readable = readableWorkItemWhere(session);
  const [subs, rows] = await Promise.all([
    db.subtask.findMany({
      where: { workItem: readable, aiState: { in: OPEN_AI_STATES } },
      orderBy: { updatedAt: "desc" },
      take: ITEM_LIMIT,
      select: {
        ...WORKFLOW_CHOICE_SELECT,
        id: true,
        title: true,
        taskNumber: true,
        aiState: true,
        aiStep: true,
        updatedAt: true,
        workItem: { select: { id: true, space: { select: { id: true, key: true } } } },
        activities: aiActivity,
      },
    }),
    db.workItem.findMany({
      where: { AND: [readable, { labels: { some: { name: { in: OPEN_AI_STATES } } } }] },
      orderBy: { updatedAt: "desc" },
      take: ITEM_LIMIT,
      select: {
        ...WORKFLOW_CHOICE_SELECT,
        id: true,
        title: true,
        taskNumber: true,
        aiStep: true,
        updatedAt: true,
        workItemType: { select: { name: true } },
        space: { select: { id: true, key: true } },
        labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
        activities: aiActivity,
      },
    }),
  ]);
  const subItems = subs.flatMap((s): FlatItem[] => {
    const code = codeOf(s.workItem.space?.key, s.taskNumber);
    if (!code || !s.aiState || !isAiState(s.aiState)) return [];
    const href = s.workItem.space ? taskUrl(null, s.workItem.space.id, s.workItem.id) : null;
    const workflowId = effectiveIdOf(workflows, null, true, pickWorkflowChoice(s));
    return [{ code, title: s.title, href, state: s.aiState, pointer: s.aiStep, since: stateSince(s.activities, s.aiState, s.updatedAt), workflowId }];
  });
  const workItems = rows.flatMap((r): FlatItem[] => {
    const code = codeOf(r.space?.key, r.taskNumber);
    const state = currentAiState(r.labels.map((l) => l.name));
    if (!code || !state || !r.space) return [];
    const workflowId = effectiveIdOf(workflows, r.workItemType?.name ?? null, false, pickWorkflowChoice(r));
    return [{ code, title: r.title, href: taskUrl(null, r.space.id, r.id), state, pointer: r.aiStep, since: stateSince(r.activities, state, r.updatedAt), workflowId }];
  });
  return [...workItems, ...subItems];
}

/** Mã việc → agent đang làm (bản chạy báo working trong 5 phút gần nhất). */
async function loadWorkingAgents(codes: readonly string[], now: Date): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (codes.length === 0) return out;
  const rows = await db.agentStatus.findMany({
    where: { state: "working", taskCode: { in: [...codes] }, updatedAt: { gte: new Date(now.getTime() - OFFLINE_AFTER_MS) } },
    select: { taskCode: true, agentName: true, user: { select: { name: true } } },
  });
  for (const r of rows) {
    if (!r.taskCode) continue;
    out.set(r.taskCode, [...(out.get(r.taskCode) ?? []), `${r.user.name} · ${r.agentName}`]);
  }
  return out;
}

/** Lịch sử đổi trạng thái AI + con trỏ bước tự thêm 30 ngày gần nhất của việc đang theo quy trình `workflowId` — gom theo việc. */
async function loadHistories(session: AuthzSession, workflows: readonly NamedWorkflow[], workflowId: string, now: Date): Promise<StepHistoryRow[][]> {
  const readable = readableWorkItemWhere(session);
  const since = new Date(now.getTime() - DURATION_WINDOW_MS);
  const base = { field: { in: ["aiState", "aiStep"] }, createdAt: { gte: since } };
  const [subRows, itemRows] = await Promise.all([
    db.subtaskActivity.findMany({
      where: { ...base, subtask: { workItem: readable } },
      orderBy: { createdAt: "desc" },
      take: DURATION_ROWS_MAX,
      select: { subtaskId: true, field: true, newValue: true, createdAt: true, subtask: { select: WORKFLOW_CHOICE_SELECT } },
    }),
    db.taskActivity.findMany({
      where: { ...base, workItem: readable },
      orderBy: { createdAt: "desc" },
      take: DURATION_ROWS_MAX,
      select: {
        workItemId: true,
        field: true,
        newValue: true,
        createdAt: true,
        workItem: { select: { ...WORKFLOW_CHOICE_SELECT, workItemType: { select: { name: true } } } },
      },
    }),
  ]);
  const rows = [
    ...subRows
      .filter((r) => effectiveIdOf(workflows, null, true, pickWorkflowChoice(r.subtask)) === workflowId)
      .map((r) => ({ id: `s:${r.subtaskId}`, field: r.field, newValue: r.newValue, createdAt: r.createdAt })),
    ...itemRows
      .filter((r) => effectiveIdOf(workflows, r.workItem.workItemType?.name ?? null, false, pickWorkflowChoice(r.workItem)) === workflowId)
      .map((r) => ({ id: `w:${r.workItemId}`, field: r.field, newValue: r.newValue, createdAt: r.createdAt })),
  ];
  const byItem = new Map<string, StepHistoryRow[]>();
  for (const r of rows) {
    const row: StepHistoryRow = { field: r.field === "aiStep" ? "aiStep" : "aiState", newValue: r.newValue, createdAt: r.createdAt };
    byItem.set(r.id, [...(byItem.get(r.id) ?? []), row]);
  }
  return [...byItem.values()];
}

function toItemView(f: FlatItem, agents: Map<string, string[]>): WorkflowItemView {
  return { key: f.code, code: f.code, title: f.title, href: f.href, plain: STATE_PLAIN[f.state], since: f.since.toISOString(), agents: agents.get(f.code) ?? [] };
}

/** Lâu nhất trước (việc chờ lâu cần chú ý). */
const oldestFirst = (a: FlatItem, b: FlatItem) => a.since.getTime() - b.since.getTime();

/** Người / lúc sửa mỗi quy trình. */
async function loadAudit(): Promise<Map<string, { updatedAt: Date; updatedBy: string }>> {
  const rows = await db.agentWorkflow.findMany({ select: { id: true, updatedAt: true, updatedBy: { select: { name: true } } } });
  return new Map(rows.map((r) => [r.id, { updatedAt: r.updatedAt, updatedBy: r.updatedBy.name }]));
}

function summaryView(w: NamedWorkflow, running: number, audit: Map<string, { updatedAt: Date; updatedBy: string }>): WorkflowSummaryView {
  const a = audit.get(w.id);
  return {
    id: w.id,
    name: w.name,
    whenToUse: w.whenToUse,
    defaultFor: w.defaultFor,
    archived: w.archived,
    running,
    summary: stepsSummary(w.steps),
    updatedAt: (a?.updatedAt ?? new Date(0)).toISOString(),
    updatedBy: a?.updatedBy ?? "",
  };
}

/** Danh sách quy trình: đang dùng trước (theo tên), đã lưu trữ sau. */
export async function loadWorkflowList(session: AuthzSession, canEdit: boolean): Promise<WorkflowListView> {
  const now = new Date();
  const workflows = await loadWorkflows(db, { fresh: true });
  const [items, audit] = await Promise.all([loadOpenItems(session, workflows), loadAudit()]);
  const running = new Map<string | null, number>();
  for (const i of items) running.set(i.workflowId, (running.get(i.workflowId) ?? 0) + 1);
  const sorted = [...workflows].sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, "vi"));
  return {
    workflows: sorted.map((w) => summaryView(w, running.get(w.id) ?? 0, audit)),
    builtinRunning: running.get(null) ?? 0,
    defaultOwners: defaultOwners(workflows),
    canEdit,
    now: now.toISOString(),
  };
}

/** Ô "Ai làm": bot đúng vai đang hoạt động, người thật chưa khoá, tên + trạng thái người / bot đang được chọn. */
async function doerOptions(steps: WorkflowSteps): Promise<DoerOptionsView> {
  const dir = await loadDoerDirectory();
  const chosen = steps.list.flatMap((e) => [e.doer?.botId, e.doer?.personId]).filter((id): id is string => !!id);
  const names = await userNames(chosen);
  return {
    bots: [...dir.bots].flatMap(([id, b]) => (isCheckRole(b.role) ? [{ id, name: b.name, role: b.role }] : [])),
    people: [...dir.people].map(([id, p]) => ({ id, name: p.name })),
    names: Object.fromEntries(names),
    unavailable: chosen.filter((id) => !dir.bots.has(id) && !dir.people.has(id)),
  };
}

/** Sơ đồ 1 quy trình: null = không có quy trình này. */
export async function loadWorkflowBoard(session: AuthzSession, workflowId: string, canEdit: boolean): Promise<WorkflowBoardView | null> {
  const now = new Date();
  const workflows = await loadWorkflows(db, { fresh: true });
  const workflow = workflows.find((w) => w.id === workflowId);
  if (!workflow) return null;
  const [allItems, histories, history, audit] = await Promise.all([
    loadOpenItems(session, workflows),
    loadHistories(session, workflows, workflowId, now),
    db.agentWorkflowHistory.findMany({
      where: { workflowId },
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
      select: { id: true, note: true, steps: true, createdAt: true, createdBy: { select: { name: true } } },
    }),
    loadAudit(),
  ]);
  const items = allItems.filter((i) => i.workflowId === workflowId);
  const agents = await loadWorkingAgents(items.map((i) => i.code), now);
  const durations = averageStepDurations(histories);
  const live: Record<string, WorkflowStepLive> = {};
  for (const { id: key } of workflow.steps.list) {
    // Bước tự thêm: việc ở 2 trạng thái chung có con trỏ = id bước.
    const inStep = items.filter((i) => stepIdOf(i.state, i.pointer) === key).sort(oldestFirst);
    const d = durations[key] ?? null;
    live[key] = {
      items: inStep.slice(0, ITEMS_PER_STEP).map((i) => toItemView(i, agents)),
      count: inStep.length,
      agents: [...new Set(inStep.flatMap((i) => agents.get(i.code) ?? []))],
      avgMs: d?.avgMs ?? null,
      samples: d?.samples ?? 0,
    };
  }
  const stuck = items.filter((i) => i.state === AI_STATES.NEEDS_HUMAN).sort(oldestFirst);
  const summary = summaryView(workflow, items.length, audit);
  return {
    workflow: summary,
    steps: workflow.steps,
    updatedAt: summary.updatedAt,
    live,
    needsHuman: { count: stuck.length, items: stuck.slice(0, ITEMS_PER_STEP).map((i) => toItemView(i, agents)) },
    history: history.map((h) => {
      const steps = readStoredSteps(h.steps);
      return {
        id: h.id,
        note: h.note,
        createdBy: h.createdBy.name,
        createdAt: h.createdAt.toISOString(),
        summary: stepsSummary(steps),
        current: JSON.stringify(steps) === JSON.stringify(workflow.steps),
      };
    }),
    defaultOwners: defaultOwners(workflows),
    canEdit,
    isAdmin: isSystemAdmin(session),
    flexUi: process.env.WORKFLOW_FLEX_UI === "1",
    doers: await doerOptions(workflow.steps),
    now: now.toISOString(),
  };
}
