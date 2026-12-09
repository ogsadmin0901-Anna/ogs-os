import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isSystemAdmin, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { needsHumanRecipient } from "@/lib/agent/needs-human-model";
import { AI_LABEL_PREFIX, AI_STATES, currentAiState, isAiState, type AiState } from "@/lib/agent/pipeline";
import { stateSince } from "@/lib/agent/live-model";
import { taskUrl } from "@/lib/agent/message-format";
import { codeReviewFactsOf, ITEM_FACTS_SELECT, needsHumanFactsOf, SUB_FACTS_SELECT, type ItemFactsRow, type SubFactsRow } from "@/lib/waiting/waiting-facts";
import { codeReviewResponsible, groupPlanProposals, type ProposalGroup, type WaitingCounts } from "@/lib/waiting/waiting-model";
import { planProposalWhere } from "@/lib/waiting/waiting-where";
import { configuredStepsOfItem, loadWorkflows } from "@/lib/agent/workflow";
import { WORKFLOW_CHOICE_SELECT, pickWorkflowChoice, type ItemWorkflowChoice, type NamedWorkflow } from "@/lib/agent/workflow-choice-model";
import { builtin, stepTitleOf } from "@/lib/agent/workflow-model";
import { activePeople } from "@/lib/agent/step-doers";

// Nạp danh sách "Chờ tôi" của 1 người: việc chờ người đó duyệt code, việc đang ở bước NGƯỜI tự thêm của quy trình chờ người đó bấm
// Xong / Trả lại (người được chỉ định còn làm việc, không thì người phụ trách việc — như Duyệt code), việc "Cần người" giao cho người đó xử lý, việc PO đề xuất chờ
// duyệt (dự án người đó là PIC; admin thấy mọi dự án). Chỉ việc người xem đọc được (readableWorkItemWhere). Ai phải xử lý: cùng luật
// với thông báo (waiting-facts.ts + waiting-model.ts / needs-human-model.ts).

/** Trần số việc đọc mỗi nhóm — dây chuyền thật chỉ vài chục việc đang chờ người. */
const ITEM_LIMIT = 300;
const WAITING_STATES: AiState[] = [AI_STATES.CODE_REVIEW, AI_STATES.HUMAN_STEP, AI_STATES.NEEDS_HUMAN];

export interface WaitingRow {
  key: string;
  code: string;
  title: string;
  spaceName: string;
  href: string;
  /** Vào bước đang chờ lúc nào (dòng lịch sử "aiState" mới nhất, không có thì lần sửa cuối). */
  since: Date;
  isSubtask: boolean;
  /** Bước người tự thêm việc đang chờ (nhóm humanSteps). */
  stepTitle?: string;
  /** Cờ rủi ro của việc (EXC-1885) — subtask không có; hiện khi là Story / Task (showsRiskFlag). */
  atRisk?: boolean;
  riskNote?: string | null;
  typeName?: string | null;
}

export interface WaitingData {
  codeReview: WaitingRow[];
  /** Việc đang ở bước NGƯỜI tự thêm của quy trình chờ người xem bấm Xong / Trả lại. */
  humanSteps: WaitingRow[];
  needsHuman: WaitingRow[];
  planProposals: ProposalGroup[];
}

const latestAiActivity = {
  where: { field: "aiState" },
  orderBy: { createdAt: "desc" },
  take: 1,
  select: { oldValue: true, newValue: true, createdAt: true },
} as const;

const SPACE = { select: { id: true, key: true, name: true } } as const;

const workItemSelect = {
  id: true,
  title: true,
  taskNumber: true,
  updatedAt: true,
  space: SPACE,
  labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
  activities: latestAiActivity,
  aiStep: true,
  workItemType: { select: { name: true } },
  atRisk: true,
  riskNote: true,
  ...WORKFLOW_CHOICE_SELECT,
  ...ITEM_FACTS_SELECT,
} satisfies Prisma.WorkItemSelect;

const subtaskSelect = {
  id: true,
  title: true,
  taskNumber: true,
  aiState: true,
  aiStep: true,
  ...WORKFLOW_CHOICE_SELECT,
  updatedAt: true,
  activities: latestAiActivity,
  workItem: { select: { id: true, space: SPACE, ...ITEM_FACTS_SELECT } },
  ...SUB_FACTS_SELECT,
} satisfies Prisma.SubtaskSelect;

interface Candidate {
  row: WaitingRow;
  /** Việc / subtask gốc (thẻ "Chờ tôi duyệt" của My Tasks — OGS-56). */
  target: { kind: "item" | "subtask"; id: string };
  state: AiState;
  item: ItemFactsRow;
  sub: SubFactsRow | null;
  /** Nhãn ngay trước lúc kẹt (dòng lịch sử vào "Cần người"); không rõ → null. */
  stuckFrom: AiState | null;
  /** Quy trình của việc: loại + lựa chọn + con trỏ bước tự thêm — để tìm người được chỉ định / tên bước. */
  workflow: { typeName: string | null; isSubtask: boolean; choice: ItemWorkflowChoice; pointer: string | null };
  /** Người quy trình chỉ định (Người duyệt code / bước người) — tính sau khi nạp (designate). */
  designatedId: string | null;
}

type Activity = { oldValue: string | null; newValue: string | null; createdAt: Date };

function stuckFromOf(activities: readonly Activity[]): AiState | null {
  const latest = activities[0];
  return latest && latest.newValue === AI_STATES.NEEDS_HUMAN && latest.oldValue && isAiState(latest.oldValue) ? latest.oldValue : null;
}

function candidate(
  base: { id: string; key: string; title: string; taskNumber: number | null; updatedAt: Date; activities: Activity[]; isSubtask: boolean },
  space: { id: string; key: string; name: string } | null,
  workItemId: string,
  state: AiState | null,
  item: ItemFactsRow,
  sub: SubFactsRow | null,
  workflow: Candidate["workflow"],
): Candidate | null {
  if (!space || base.taskNumber == null || !state || !WAITING_STATES.includes(state)) return null;
  return {
    row: {
      key: base.key,
      code: `${space.key}-${base.taskNumber}`,
      title: base.title,
      spaceName: space.name,
      href: taskUrl(null, space.id, workItemId),
      since: stateSince(base.activities, state, base.updatedAt),
      isSubtask: base.isSubtask,
    },
    target: { kind: base.isSubtask ? "subtask" : "item", id: base.id },
    state,
    item,
    sub,
    stuckFrom: stuckFromOf(base.activities),
    workflow,
    designatedId: null,
  };
}

async function loadPipelineCandidates(session: AuthzSession): Promise<Candidate[]> {
  const readable = readableWorkItemWhere(session);
  const [items, subs] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [readable, { labels: { some: { name: { in: WAITING_STATES } } } }] },
      orderBy: { updatedAt: "asc" },
      take: ITEM_LIMIT,
      select: workItemSelect,
    }),
    db.subtask.findMany({
      where: { workItem: readable, aiState: { in: WAITING_STATES } },
      orderBy: { updatedAt: "asc" },
      take: ITEM_LIMIT,
      select: subtaskSelect,
    }),
  ]);
  const fromItems = items.map((r) => {
    const typeName = r.workItemType?.name ?? null;
    const c = candidate({ ...r, key: `w:${r.id}`, isSubtask: false }, r.space, r.id, currentAiState(r.labels.map((l) => l.name)), r, null, {
      typeName,
      isSubtask: false,
      choice: pickWorkflowChoice(r),
      pointer: r.aiStep,
    });
    return c && { ...c, row: { ...c.row, atRisk: r.atRisk, riskNote: r.riskNote, typeName } };
  });
  const fromSubs = subs.map((r) =>
    candidate(
      { ...r, key: `s:${r.id}`, isSubtask: true },
      r.workItem.space,
      r.workItem.id,
      r.aiState && isAiState(r.aiState) ? r.aiState : null,
      r.workItem,
      r,
      { typeName: null, isSubtask: true, choice: pickWorkflowChoice(r), pointer: r.aiStep },
    ),
  );
  return designate([...fromItems, ...fromSubs].filter((c): c is Candidate => c !== null), await loadWorkflows());
}

/**
 * Người quy trình chỉ định (còn làm việc) cho việc chờ duyệt code / ở bước người; tên bước người. Việc ở bước người mà bước không còn
 * trong quy trình → bỏ (sơ đồ / Cần người xử lý).
 */
async function designate(candidates: Candidate[], workflows: readonly NamedWorkflow[]): Promise<Candidate[]> {
  const withStep = candidates.flatMap((c): Candidate[] => {
    if (c.state !== AI_STATES.CODE_REVIEW && c.state !== AI_STATES.HUMAN_STEP) return [c];
    const steps = configuredStepsOfItem(workflows, c.workflow.typeName, c.workflow.isSubtask, c.workflow.choice);
    if (c.state === AI_STATES.CODE_REVIEW) return [{ ...c, designatedId: builtin(steps, "approve").doer?.personId ?? null }];
    const step = steps.list.find((e) => e.id === c.workflow.pointer && e.kind === "human");
    return step ? [{ ...c, designatedId: step.doer?.personId ?? null, row: { ...c.row, stepTitle: stepTitleOf(step) } }] : [];
  });
  const active = await activePeople(withStep.map((c) => c.designatedId));
  return withStep.map((c) => (c.designatedId && !active.has(c.designatedId) ? { ...c, designatedId: null } : c));
}

/** Người phải xử lý việc đang chờ (cùng luật với thông báo; actorId null — danh sách không loại ai). */
function responsibleOf(c: Candidate): string | null {
  if (c.state === AI_STATES.CODE_REVIEW || c.state === AI_STATES.HUMAN_STEP) {
    return codeReviewResponsible({ ...codeReviewFactsOf(c.item, c.sub, null), designatedId: c.designatedId });
  }
  return needsHumanRecipient(needsHumanFactsOf(c.item, c.sub, null, c.stuckFrom));
}

/** Việc PO đề xuất chờ duyệt của các dự án `projectIds` mà người xem đọc được. */
function proposalItemsWhere(session: AuthzSession, projectIds: readonly string[]): Prisma.WorkItemWhereInput {
  return { AND: [readableWorkItemWhere(session), planProposalWhere(projectIds)] };
}

async function loadPlanProposals(session: AuthzSession): Promise<ProposalGroup[]> {
  const projects = await db.spaceProject.findMany({
    where: isSystemAdmin(session) ? {} : { ownerId: session.user.id },
    select: { id: true, name: true, spaceId: true, ownerId: true, space: { select: { name: true } } },
  });
  if (projects.length === 0) return [];
  const items = await db.workItem.findMany({
    where: proposalItemsWhere(session, projects.map((p) => p.id)),
    select: { createdAt: true, projectGroup: { select: { projectId: true } }, parent: { select: { projectGroup: { select: { projectId: true } } } } },
  });
  return groupPlanProposals(
    projects.map((p) => ({ id: p.id, name: p.name, spaceId: p.spaceId, spaceName: p.space.name, ownerId: p.ownerId })),
    items.map((it) => ({ projectId: it.projectGroup?.projectId ?? it.parent?.projectGroup?.projectId ?? null, createdAt: it.createdAt })),
    session.user.id,
  );
}

/**
 * Phần lọc "của tôi" của tab Chờ tôi: việc trong dây chuyền người xem phải xử lý (duyệt code, bước người, Cần người). Dùng chung cho
 * tab Chờ tôi (loadWaiting) và thẻ "Chờ tôi duyệt" của My Tasks (loadWaitingTargets).
 */
async function loadMyPipelineCandidates(session: AuthzSession): Promise<Candidate[]> {
  const candidates = await loadPipelineCandidates(session);
  return candidates.filter((c) => responsibleOf(c) === session.user.id);
}

const oldestFirst = (a: WaitingRow, b: WaitingRow) => a.since.getTime() - b.since.getTime();

export async function loadWaiting(session: AuthzSession): Promise<WaitingData> {
  const [mine, planProposals] = await Promise.all([loadMyPipelineCandidates(session), loadPlanProposals(session)]);
  const rowsOf = (state: AiState) => mine.filter((c) => c.state === state).map((c) => c.row).sort(oldestFirst);
  return {
    codeReview: rowsOf(AI_STATES.CODE_REVIEW),
    humanSteps: rowsOf(AI_STATES.HUMAN_STEP),
    needsHuman: rowsOf(AI_STATES.NEEDS_HUMAN),
    planProposals,
  };
}

/** Số việc thật sự chờ người này (việc PO đề xuất: chỉ dự án mình là PIC — admin xem dự án khác không tính). */
export function waitingCountsOf(data: WaitingData): WaitingCounts {
  return {
    codeReview: data.codeReview.length,
    humanSteps: data.humanSteps.length,
    needsHuman: data.needsHuman.length,
    planProposals: data.planProposals.filter((g) => g.mine).reduce((n, g) => n + g.count, 0),
  };
}

/** Việc / subtask đang chờ người xem xử lý — cùng tập với số "Chờ tôi" (waitingCountsOf). */
export interface WaitingTargets {
  itemIds: string[];
  subtaskIds: string[];
}

/**
 * Tập việc tab "Chờ tôi" tính là của người xem, ở dạng id (thẻ "Chờ tôi duyệt" của My Tasks — OGS-56): việc trong dây chuyền người xem
 * phải xử lý + việc PO đề xuất chờ duyệt của dự án người xem là PIC (như waitingCountsOf — admin xem dự án khác không tính).
 */
export async function loadWaitingTargets(session: AuthzSession): Promise<WaitingTargets> {
  const [mine, ownedProjects] = await Promise.all([
    loadMyPipelineCandidates(session),
    db.spaceProject.findMany({ where: { ownerId: session.user.id }, select: { id: true } }),
  ]);
  const proposals =
    ownedProjects.length === 0
      ? []
      : await db.workItem.findMany({
          where: proposalItemsWhere(session, ownedProjects.map((p) => p.id)),
          select: { id: true },
          orderBy: { createdAt: "asc" },
          take: ITEM_LIMIT,
        });
  const itemIds = new Set([...mine.flatMap((c) => (c.target.kind === "item" ? [c.target.id] : [])), ...proposals.map((p) => p.id)]);
  const subtaskIds = new Set(mine.flatMap((c) => (c.target.kind === "subtask" ? [c.target.id] : [])));
  return { itemIds: [...itemIds], subtaskIds: [...subtaskIds] };
}
