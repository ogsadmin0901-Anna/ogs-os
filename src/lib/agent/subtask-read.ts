import "server-only";
import { agentReadyWhere } from "@/lib/agent/agent-start-model";
import type { Prisma } from "@prisma/client";
import { hideUnreadableProjects } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { taskUrl } from "@/lib/agent/message-format";
import { DONE_COMMENT_DAYS, DONE_READ_STATES, PENDING_COMMENT_SCAN, pendingComments, roleNeededFor, type AgentRole } from "@/lib/agent/pending";
import { AI_LABEL_PREFIX, AI_STATE_META } from "@/lib/agent/pipeline";
import { toPlanStatus } from "@/lib/projects/plan";
import { questionsByComment } from "@/lib/agent/questions";
import { loadRepoRegistry } from "@/lib/agent/repos";
import { resolveTaskRepos } from "@/lib/agent/repo-model";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { effectiveManager } from "@/lib/work-item-manager-model";
import { isDirectSubtaskFor, subtaskAssignedByOf } from "@/lib/agent/direct-work";
import { COMMENT_LIMIT, COMMENT_SELECT, mediaCollector, spaceOwnersOf } from "@/lib/agent/task-detail-parts";
import { NEWEST_COMMENTS_ORDER, oldestFirst } from "@/lib/agent/task-ref-model";
import { RUN_CHECKS_SELECT, pickRunChecks } from "@/lib/agent/run-checks-model";
import { configuredStepsOfItem, loadWorkflows, workflowOfItem } from "@/lib/agent/workflow";
import { agentStepRole, pendingAllowed, pendingForBot, pendingRole } from "@/lib/agent/workflow-flow-model";
import { agentWorkflowView } from "@/lib/agent/workflow-agent-view";
import { WORKFLOW_CHOICE_SELECT, pickWorkflowChoice } from "@/lib/agent/workflow-choice-model";
import {
  isPipelineSubtask,
  isUnstartedSubtaskFor,
  SUBTASK_TYPE_NAME,
  subtaskAiState,
  subtaskCode,
  type SubtaskCandidate,
} from "@/lib/agent/subtask-read-model";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Subtask giao thẳng cho bot = 1 việc như task (Luật nhận — subtask-read-model.ts): chi tiết GET /tasks/<mã subtask>, danh sách dây
// chuyền / chưa nhận, /pending. Quyền xem subtask = quyền xem việc cha (readableWorkItemWhere trên cha). Cùng hình dạng serializeTask.

const PROJECT_SELECT = { select: { project: { select: { id: true, name: true, planStatus: true } } } } as const;

const PARENT_SELECT = {
  id: true,
  title: true,
  taskNumber: true,
  assigneeId: true,
  space: { select: { id: true, key: true, name: true, type: true } },
  reporter: { select: { id: true, name: true, username: true } },
  manager: { select: { name: true, username: true } },
  // Dự án chứa việc cha: Epic gắn dự án (cha là Epic), hoặc dự án của Epic chứa cha.
  projectGroup: PROJECT_SELECT,
  parent: { select: { projectGroup: PROJECT_SELECT } },
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  taskNumber: true,
  deadline: true,
  createdAt: true,
  updatedAt: true,
  aiState: true,
  /** Con trỏ bước tự thêm (ai:cho-buoc-agent / ai:cho-nguoi) — `workflow.current` của task detail. */
  aiStep: true,
  repoKeys: true,
  assignee: { select: { id: true, name: true, username: true } },
  reporter: { select: { id: true, name: true, username: true } },
  manager: { select: { name: true, username: true } },
  workItem: { select: PARENT_SELECT },
} satisfies Prisma.SubtaskSelect;

type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;

function candidateOf(row: { assignee: { id: string } | null; status: string; aiState: string | null; workItem: { assigneeId: string | null } }): SubtaskCandidate {
  return { assigneeId: row.assignee?.id ?? null, status: row.status, aiState: row.aiState, parentAssigneeId: row.workItem.assigneeId };
}

/**
 * Subtask dạng 1 task trong danh sách (cùng khoá serializeTask): `type` "Subtask", `labels` [] (subtask không có nhãn), `aiState` từ
 * cột, space / dự án của việc cha, `parent` = mã + tiêu đề việc cha. Người tạo subtask không rõ → người tạo việc cha (bộ chạy giao lại).
 */
export function serializeSubtask(row: SubtaskRow) {
  const parent = row.workItem;
  const space = parent.space;
  const state = subtaskAiState(row.aiState);
  const project = parent.projectGroup?.project ?? parent.parent?.projectGroup?.project ?? null;
  const reporter = row.reporter ?? parent.reporter;
  const manager = effectiveManager(row.manager, parent.manager);
  return {
    code: subtaskCode(space?.key, row.taskNumber),
    id: row.id,
    title: row.title,
    space: space ? { key: space.key, name: space.name, type: space.type } : null,
    type: SUBTASK_TYPE_NAME,
    status: row.status,
    priority: row.priority,
    assignee: row.assignee?.name ?? null,
    assigneeUsername: row.assignee?.username ?? null,
    reporter: reporter?.name ?? null,
    reporterUsername: reporter?.username ?? null,
    /** Người phụ trách (người thật): của subtask, trống thì của việc cha. Người đầu tiên để hỏi / trả việc / báo "Cần người". */
    manager: manager ? { username: manager.username, name: manager.name } : null,
    deadline: row.deadline ? row.deadline.toISOString().slice(0, 10) : null,
    labels: [] as string[],
    aiState: state,
    aiStateTitle: state ? AI_STATE_META[state].title : null,
    project: project ? { id: project.id, name: project.name, planStatus: toPlanStatus(project.planStatus) } : null,
    /** Repo subtask tự khai ([] = dùng repo việc cha — repo hiệu lực ở GET /tasks/<mã subtask>). */
    repoKeys: [...row.repoKeys],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    /** Việc cha (US / Task / Bug chứa subtask) — chỉ là ngữ cảnh, bot làm đúng phần subtask. */
    parent: { code: subtaskCode(space?.key, parent.taskNumber), title: parent.title },
  };
}

export type SubtaskSummary = ReturnType<typeof serializeSubtask>;

/** Trần số subtask đọc mỗi lần lọc (Luật nhận lọc lại trên từng dòng — đọc dư để không hụt sau khi lọc). */
const SUBTASK_SCAN_LIMIT = 100;

/**
 * Subtask đang trong dây chuyền AI (GET /tasks?state=…): cột aiState = `state` (bỏ trống / "*" = mọi trạng thái ai:*), việc cha bot
 * xem được, Luật nhận; `mine` = người làm subtask thuộc các username này. Cũ nhất trước.
 */
export async function listPipelineSubtasks(
  session: AuthzSession,
  opts: { state?: string; spaceKey?: string; mine?: string[] | null; limit: number },
): Promise<SubtaskSummary[]> {
  const rows = await db.subtask.findMany({
    where: {
      AND: [
        { workItem: readableWorkItemWhere(session) },
        opts.state ? { aiState: opts.state } : { aiState: { startsWith: AI_LABEL_PREFIX } },
        opts.mine ? { assignee: { username: { in: [...opts.mine] } } } : { assigneeId: { not: null } },
        ...(opts.spaceKey ? [{ workItem: { space: { key: opts.spaceKey } } }] : []),
      ],
    },
    orderBy: [{ createdAt: "asc" }],
    take: SUBTASK_SCAN_LIMIT,
    select: SUBTASK_SELECT,
  });
  return rows.filter((r) => isPipelineSubtask(candidateOf(r))).slice(0, opts.limit).map(serializeSubtask);
}

/**
 * Subtask bot `botId` chưa nhận (listUnstartedTasks): giao cho bot, chưa có trạng thái AI, Luật nhận; việc cha bot xem được, ở space
 * Scrum, không phải Epic, thoả `parentWhere` (ngoài plan chưa duyệt, sprint tuần này — tasks.ts dựng). Mặc định: subtask TO DO tạo
 * hoặc được giao (subtask_activity) cho bot từ `since`; `currentSprint`: chưa DONE, không giới hạn ngày. Cũ nhất trước.
 */
export async function listUnstartedSubtasks(
  session: AuthzSession,
  opts: {
    botId: string;
    since: Date;
    currentSprint: boolean;
    parentWhere: Prisma.WorkItemWhereInput[];
    spaceKey?: string;
    limit: number;
    /** Lọc thêm trên subtask (quy trình áp cho subtask bật bước của bot — workflow-choice-model.ts stepEnabledSubtaskWhere). */
    subtaskWhere?: Prisma.SubtaskWhereInput;
  },
): Promise<SubtaskSummary[]> {
  const { botId, since } = opts;
  const own: Prisma.SubtaskWhereInput = opts.currentSprint
    ? { assigneeId: botId, aiState: null, status: OPEN_STATUS }
    : {
        assigneeId: botId,
        aiState: null,
        status: OPEN_STATUS,
        OR: [{ createdAt: { gte: since } }, { activities: { some: { field: "assigneeId", newValue: botId, createdAt: { gte: since } } } }],
      };
  const parent: Prisma.WorkItemWhereInput[] = [
    readableWorkItemWhere(session),
    { space: { type: "SCRUM" } },
    { NOT: { workItemType: { is: { name: EPIC_TYPE_NAME } } } },
    // Luật nhận: việc cha giao chính bot → subtask là checklist của US (không nhận riêng). NULL viết riêng — `not` bỏ dòng NULL.
    { OR: [{ assigneeId: null }, { assigneeId: { not: botId } }] },
    ...opts.parentWhere,
    ...(opts.spaceKey ? [{ space: { key: opts.spaceKey } }] : []),
  ];
  const rows = await db.subtask.findMany({
    where: { AND: [own, ...(opts.subtaskWhere ? [opts.subtaskWhere] : []), { workItem: { AND: parent } }] },
    orderBy: [{ createdAt: "asc" }],
    take: opts.limit,
    select: SUBTASK_SELECT,
  });
  return rows.filter((r) => isUnstartedSubtaskFor(candidateOf(r), botId)).map(serializeSubtask);
}

/** Trần số subtask trong dây chuyền đọc mỗi lần /pending (như work_item: 200). */
const PENDING_SUBTASK_LIMIT = 200;

/** Subtask trong dây chuyền cần vai nào làm tiếp (/pending) — cùng luật roleNeededFor của task, bình luận của subtask. */
export async function pendingSubtaskWork(
  session: AuthzSession,
  mine: string[] | null | undefined,
): Promise<{ code: string | null; state: string; role: AgentRole }[]> {
  const rows = await db.subtask.findMany({
    where: {
      AND: [
        { workItem: readableWorkItemWhere(session) },
        // Subtask theo giờ hẹn "Agent bắt đầu từ" của việc cha (lib/agent/agent-start-model.ts).
        { workItem: agentReadyWhere(new Date()) },
        { aiState: { startsWith: AI_LABEL_PREFIX } },
        // Subtask người đã chuyển Done → agent không nhận lại — trừ PO đọc bình luận người mới (ai:xong / ai:can-nguoi / ai:cho-duyet-code,
        // bình luận trong 7 ngày — roleNeededFor, như work item).
        {
          OR: [
            { status: OPEN_STATUS },
            {
              aiState: { in: [...DONE_READ_STATES] },
              comments: { some: { createdAt: { gte: new Date(Date.now() - DONE_COMMENT_DAYS * 86_400_000) }, author: { agentTokens: { none: {} } } } },
            },
          ],
        },
        mine ? { assignee: { username: { in: [...mine] } } } : { assigneeId: { not: null } },
      ],
    },
    take: PENDING_SUBTASK_LIMIT,
    orderBy: { updatedAt: "desc" },
    select: {
      ...RUN_CHECKS_SELECT,
      ...WORKFLOW_CHOICE_SELECT,
      taskNumber: true,
      status: true,
      aiState: true,
      aiStep: true,
      assignee: { select: { id: true } },
      workItem: { select: { assigneeId: true, space: { select: { key: true } } } },
      comments: {
        orderBy: { createdAt: "desc" },
        take: PENDING_COMMENT_SCAN,
        select: { content: true, createdAt: true, author: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
      },
      // Lúc subtask vào trạng thái AI hiện tại (roleNeededFor).
      activities: { where: { field: "aiState" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });
  const workflows = await loadWorkflows();
  return rows.flatMap((row) => {
    const state = subtaskAiState(row.aiState);
    if (!state || !isPipelineSubtask(candidateOf(row))) return [];
    // Quy trình áp cho subtask (đã chọn, hoặc mặc định "Subtask" / "*"): vai của bước đang tắt không thấy việc; bước giao riêng 1 bot
    // → chỉ bot đó thấy; bước agent tự thêm → vai theo kiểu agent của bước (workflow-flow-model.ts).
    const steps = configuredStepsOfItem(workflows, null, true, pickWorkflowChoice(row));
    const needed = roleNeededFor(state, pendingComments(row.comments), {
      stepRole: agentStepRole(steps, row.aiStep),
      enteredAt: row.activities[0]?.createdAt ?? null,
      statusDone: row.status === "DONE",
    });
    const role = pendingRole(steps, pickRunChecks(row), state, needed, row.aiStep);
    const visible = role && pendingAllowed(steps, pickRunChecks(row), state, role, row.aiStep) && pendingForBot(steps, state, row.aiStep, session.user.id);
    return visible ? [{ code: subtaskCode(row.workItem.space?.key, row.taskNumber), state, role }] : [];
  });
}

const DETAIL_SELECT = {
  ...SUBTASK_SELECT,
  ...RUN_CHECKS_SELECT,
  ...WORKFLOW_CHOICE_SELECT,
  description: true,
  workItem: { select: { ...PARENT_SELECT, description: true, agentGuide: true, repoKeys: true } },
} satisfies Prisma.SubtaskSelect;

/** Trần file đính kèm (của việc cha — file subtask lưu vào việc cha) như task. */
const ATTACHMENT_LIMIT = 50;

/**
 * GET /tasks/<mã subtask> (id đã kiểm xem được qua resolveTaskRef): cùng hình dạng chi tiết task. Mô tả / bình luận của subtask;
 * `parent` = mã, tiêu đề, mô tả (chữ) việc cha làm ngữ cảnh; repo = repo subtask, rỗng thì repo việc cha; url = trang việc cha;
 * file đính kèm = của việc cha; `subtasks` [], `subtaskScope` false.
 */
export async function getSubtaskDetail(session: AuthzSession, subtaskId: string) {
  const [row, comments, registry, workflowRows] = await Promise.all([
    db.subtask.findUnique({ where: { id: subtaskId }, select: DETAIL_SELECT }),
    // MỚI NHẤT trước rồi đảo lại (oldestFirst): việc quá COMMENT_LIMIT bình luận vẫn thấy bình luận mới của người.
    db.comment.findMany({ where: { subtaskId }, orderBy: [...NEWEST_COMMENTS_ORDER], take: COMMENT_LIMIT, select: COMMENT_SELECT }).then(oldestFirst),
    loadRepoRegistry(),
    loadWorkflows(),
  ]);
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  const parent = row.workItem;
  const repoKeys = row.repoKeys.length > 0 ? row.repoKeys : parent.repoKeys;
  const effectiveRepos = resolveTaskRepos(repoKeys, registry.rows);
  const assigneeId = row.assignee?.id ?? null;
  const [attachments, questions, assignedBy, direct, owners] = await Promise.all([
    db.attachment.findMany({
      where: { workItemId: parent.id },
      orderBy: { createdAt: "asc" },
      take: ATTACHMENT_LIMIT,
      select: { fileName: true, fileUrl: true, mimeType: true, fileSize: true },
    }),
    questionsByComment(comments.map((c) => c.id)),
    subtaskAssignedByOf(row.id, assigneeId),
    isDirectSubtaskFor(session.user.id, { id: row.id, workItemId: parent.id, ...candidateOf(row) }),
    spaceOwnersOf(parent.space?.id),
  ]);
  // Dự án Riêng tư bot không xem được (EXC-1788) → `project` null.
  const [summary] = await hideUnreadableProjects(session, [serializeSubtask(row)]);
  const media = mediaCollector();
  const description = media.text(row.description, "mô tả");
  const parentDescription = media.text(parent.description, `mô tả việc cha ${summary.parent.code ?? parent.title}`);
  const commentList = comments.map((c) => ({
    id: c.id,
    author: c.author.name,
    authorUsername: c.author.username,
    authorIsBot: c.author.agentTokens.length > 0,
    createdAt: c.createdAt.toISOString(),
    text: media.text(c.content, `bình luận của ${c.author.name}`),
    question: questions.get(c.id) ?? null,
  }));
  for (const a of attachments) media.attachment(a);
  return {
    ...summary,
    // Subtask không có ô hướng dẫn riêng: đọc hướng dẫn của US / Task cha (lib/agent/agent-guide-model.ts).
    parent: { ...summary.parent, description: parentDescription, agentGuide: media.text(parent.agentGuide, `hướng dẫn chi tiết cho Agent của việc cha ${summary.parent.code ?? parent.title}`) },
    spaceOwners: owners.map((m) => m.name),
    spaceOwnerUsernames: owners.map((m) => m.username),
    url: parent.space ? taskUrl(process.env.NEXTAUTH_URL, parent.space.id, parent.id) : null,
    assignedBy,
    direct,
    description,
    comments: commentList,
    subtasks: [] as never[],
    subtaskScope: false,
    /** Chạy / bỏ qua Agent UI/UX + Agent Tester của chính subtask (như task — lib/agent/run-checks-model.ts). */
    ...pickRunChecks(row),
    /** Quy trình HIỆU LỰC của subtask (đã chọn, không thì mặc định "Subtask" / "*") — như task: { id, name, locked, workType, steps, order, current }. */
    workflow: await agentWorkflowView(
      workflowOfItem(workflowRows, { typeName: null, isSubtask: true, labels: [], checks: pickRunChecks(row), choice: pickWorkflowChoice(row) }),
      subtaskAiState(row.aiState),
      row.aiStep,
    ),
    repos: effectiveRepos.repos,
    reposSource: effectiveRepos.source,
    media: media.list,
    attachments: attachments.map((a) => ({ fileName: a.fileName, url: a.fileUrl, mimeType: a.mimeType, fileSize: a.fileSize })),
  };
}
