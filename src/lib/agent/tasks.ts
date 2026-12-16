import "server-only";
import { agentReadyWhere } from "@/lib/agent/agent-start-model";
import { Prisma } from "@prisma/client";
import { hideUnreadableProjects } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { allowedSpaceWhere, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { isAgentStopped } from "@/lib/agent/control";
import { htmlToText } from "@/lib/agent/markdown";
import { COMMENT_LIMIT, COMMENT_SELECT, mediaCollector, spaceOwnersOf } from "@/lib/agent/task-detail-parts";
import { checklistCompletesParent } from "@/lib/checklist-auto-done";
import { buildTaskMessage, taskUrl } from "@/lib/agent/message-format";
import { createDM, sendMessage } from "@/actions/chat";
import { canUserSeeWorkItem, isSystemAdmin, userHasPermission } from "@/lib/permissions";
import type { BrowseQuery } from "@/lib/agent/task-browse";
import { questionsByComment } from "@/lib/agent/questions";
import { vnToday } from "@/lib/agent/sprint-scope";
import { ACK_PREFIX } from "@/lib/agent/pending";
import { botScopeWhere } from "@/lib/agent/asker";
import { directAssignBlockReason, planHoldReason, type Assigner, type DirectAssignFacts, type PlanHold } from "@/lib/agent/direct-assign";
import { toPlanStatus } from "@/lib/projects/plan";
import { notHeldByPlanWhere, toPlanItemState } from "@/lib/projects/plan-item";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { adoptTransitionFacts } from "@/lib/agent/discovery-facts";
import { adoptTransitionAllowed } from "@/lib/discovery-queue";
import { loadRepoRegistry } from "@/lib/agent/repos";
import { assignedByOf, isDirectWorkFor } from "@/lib/agent/direct-work";
import { reopenDoneItem } from "@/lib/agent/send-back";
import { resolveTaskRepos } from "@/lib/agent/repo-model";
import { getSubtaskDetail, listPipelineSubtasks, listUnstartedSubtasks, type SubtaskSummary } from "@/lib/agent/subtask-read";
import { mergeOldestFirst } from "@/lib/agent/subtask-read-model";
import { isMergeSuccess } from "@/lib/agent/release-model";
import { workStageOf } from "@/lib/work-stage-model";
import { hasPendingRelease, recordMerges } from "@/lib/agent/release-merges";
import {
  AI_LABEL_PREFIX,
  AI_STATE_META,
  AI_STATES,
  canTransition,
  currentAiState,
  isAiState,
  isApprovalText,
  isHumanOnlyEdge,
  needsHumanDoneComment,
  parseTaskCode,
  stuckResumeBlockReason,
  type AiState,
} from "@/lib/agent/pipeline";
import { notifyNeedsHuman } from "@/lib/agent/needs-human-notify";
import { notifyCodeReview, notifyHumanStep } from "@/lib/waiting/waiting-notify";
import { editableRef, lockRef, logActivity, readAiState, readAiStep, resolveTaskRef, writeAiState, writeAiStep } from "@/lib/agent/task-ref";
import { loadWorkflows, unstartedStepOf, workflowForRef, workflowOfItem } from "@/lib/agent/workflow";
import { WORKFLOW_CHOICE_SELECT, pickWorkflowChoice, stepEnabledSubtaskWhere, stepEnabledWhere } from "@/lib/agent/workflow-choice-model";
import type { EffectiveStepView, EffectiveWorkflow } from "@/lib/agent/workflow-model";
import {
  botMayLeave,
  isPointerState,
  nextTarget,
  resumableStep,
  skipComment,
  sourceStepId,
  stepBotOf,
  testingPathBlock,
  workflowClaimBlock,
  workflowEdge,
} from "@/lib/agent/workflow-flow-model";
import { agentWorkflowView } from "@/lib/agent/workflow-agent-view";
import { userNames } from "@/lib/agent/step-doers";
import { plainTextToHtml } from "@/lib/plain-html";
import { RUN_CHECKS_SELECT, pickRunChecks } from "@/lib/agent/run-checks-model";
import { commentScope, NEWEST_COMMENTS_ORDER, oldestFirst, type TaskRef } from "@/lib/agent/task-ref-model";
import { logSubtaskChanges } from "@/lib/subtask-activity";
import { assignerOf } from "@/lib/agent/assignment-chain";
import { devBotIdsAmong, loadAssignmentHistory } from "@/lib/agent/assignment-history";
import { claimBlockReason } from "@/lib/agent/dev-takeover-model";
import { checklistSync, isWorkingState, parentCompletesAfterSubtaskDone, stateMismatch, workStatusAfter } from "@/lib/agent/subtask-transition-model";
import { OPEN_STATUS, isClosedStatus } from "@/lib/work-item-status";
import { normalizeTaskCode } from "@/lib/work-item-task-code";

// Đọc / đổi trạng thái task cho agent. Mọi truy vấn đi qua readableWorkItemWhere + assertWorkItemAccess (quyền như người thật).

const TASK_SELECT = {
  id: true,
  title: true,
  description: true,
  agentGuide: true,
  demoVideo: true,
  agentStartAt: true,
  status: true,
  priority: true,
  taskNumber: true,
  /** Mã hiển thị TASK-#### (OGS-35) — `code` (KEY-12) vẫn là khoá của API. */
  taskCode: true,
  blockedReason: true,
  deadline: true,
  createdAt: true,
  updatedAt: true,
  space: { select: { id: true, key: true, name: true, type: true } },
  workItemType: { select: { name: true } },
  assignee: { select: { id: true, name: true, username: true } },
  reporter: { select: { id: true, name: true, username: true } },
  manager: { select: { name: true, username: true } },
  labels: { select: { name: true } },
  ...RUN_CHECKS_SELECT,
  /** Quy trình agent đã chọn cho việc (lib/agent/workflow-choice-model.ts) — quy trình hiệu lực: `workflow` ở GET /tasks/KEY-12. */
  ...WORKFLOW_CHOICE_SELECT,
  /** Key repo việc tự khai (agent làm nhiều repo) — repo hiệu lực tính ở getTaskDetail. */
  repoKeys: true,
  /** Con trỏ bước tự thêm (ai:cho-buoc-agent / ai:cho-nguoi) — `workflow.current` ở GET /tasks/KEY-12. */
  aiStep: true,
  /** Lần gộp theo repo (Chờ phát hành — lib/agent/release-merges.ts) → `stage`. */
  merges: { select: { releasedAt: true } },
  // Việc PO đề xuất (duyệt từng việc — lib/projects/plan-item.ts): null = việc người tạo.
  planState: true,
  planNote: true,
  // Dự án của việc: Epic gắn dự án, hoặc dự án của Epic cha (bộ chạy agent biết US có thuộc plan không).
  projectGroup: { select: { project: { select: { id: true, name: true, planStatus: true } } } },
  parent: { select: { projectGroup: { select: { project: { select: { id: true, name: true, planStatus: true } } } } } },
} satisfies Prisma.WorkItemSelect;

type TaskRow = Prisma.WorkItemGetPayload<{ select: typeof TASK_SELECT }>;

/** 1 việc trong danh sách agent: task (serializeTask, `parent` null) hoặc subtask giao bot (serializeSubtask, `parent` = việc cha). */
type TaskSummary = ReturnType<typeof serializeTask> | SubtaskSummary;

export function taskCode(row: { space: { key: string } | null; taskNumber: number | null }): string | null {
  return row.space && row.taskNumber != null ? `${row.space.key}-${row.taskNumber}` : null;
}

/**
 * Id task từ mã "KEY-12" (đã kiểm xem được). Không có / không xem được → cùng 1 câu lỗi. `scopeUserId` (trả lời thay người hỏi):
 * bot cũng phải xem được task (space bot là thành viên + mức bảo mật của bot).
 */
export async function resolveTaskId(session: AuthzSession, code: string, scopeUserId?: string): Promise<string> {
  const parsed = parseTaskCode(code);
  if (!parsed) throw new AgentApiError(400, `Mã task "${code}" không hợp lệ (dạng KEY-12)`);
  const scope: Prisma.WorkItemWhereInput[] = scopeUserId ? [botScopeWhere(scopeUserId)] : [];
  const row = await db.workItem.findFirst({
    where: { AND: [{ taskNumber: parsed.number, space: { key: parsed.key } }, readableWorkItemWhere(session), ...scope] },
    select: { id: true },
  });
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  return row.id;
}

export function serializeTask(row: TaskRow) {
  const labels = row.labels.map((l) => l.name);
  const state = currentAiState(labels);
  const project = row.projectGroup?.project ?? row.parent?.projectGroup?.project ?? null;
  return {
    code: taskCode(row),
    /** Mã hiển thị chính trên màn hình (TASK-####, 1 dãy toàn hệ thống — OGS-35); null = DB chưa đánh số. API vẫn gọi theo `code`. */
    taskCode: row.taskCode,
    id: row.id,
    title: row.title,
    space: row.space ? { key: row.space.key, name: row.space.name, type: row.space.type } : null,
    type: row.workItemType?.name ?? null,
    status: row.status,
    /** Lý do bị chặn (status BLOCKED). */
    blockedReason: row.blockedReason,
    priority: row.priority,
    assignee: row.assignee?.name ?? null,
    assigneeUsername: row.assignee?.username ?? null,
    reporter: row.reporter?.name ?? null,
    /** Người tạo US — người đầu tiên cần hỏi khi chưa rõ (qms_send_message tới username này). */
    reporterUsername: row.reporter?.username ?? null,
    /** Người phụ trách (người thật) — người đầu tiên để hỏi / trả việc / báo "Cần người" / duyệt code. null = chưa chọn. */
    manager: row.manager ? { username: row.manager.username, name: row.manager.name } : null,
    deadline: row.deadline ? row.deadline.toISOString().slice(0, 10) : null,
    labels: labels.filter((n) => !n.startsWith(AI_LABEL_PREFIX)),
    aiState: state,
    aiStateTitle: state ? AI_STATE_META[state].title : null,
    /** Giai đoạn cho người đọc (lib/work-stage-model.ts): { key, label } — vd "release" / "Chờ phát hành"; null = việc thường. */
    stage: stageView(row.status, labels, row.merges),
    /** Dự án chứa việc (Epic gắn dự án / US con của Epic đó). planStatus null = dự án không lên plan bằng agent. */
    project: project ? { id: project.id, name: project.name, planStatus: toPlanStatus(project.planStatus) } : null,
    /** Việc PO đề xuất: "de-xuat" | "can-sua" | "da-duyet" | "da-bo"; null = việc người tạo (PO không sửa). */
    planState: toPlanItemState(row.planState),
    /** Góp ý của người duyệt khi "Góp ý" (việc can-sua) — PO đọc để sửa đúng việc này. */
    planNote: row.planNote,
    /** Key repo việc tự khai ([] = chưa chọn — Agent Dev hỏi PO chọn). Repo hiệu lực: `repos` / `reposSource` ở GET /tasks/KEY-12. */
    repoKeys: [...row.repoKeys],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    /** Việc cha của SUBTASK (subtask-read.ts) — task thường luôn null (Epic chứa US xem `project`). */
    parent: null,
  };
}

function stageView(status: string, labels: readonly string[], merges: ReadonlyArray<{ releasedAt: Date | null }>): { key: string; label: string } | null {
  const stage = workStageOf({ status, labelNames: labels, merges });
  return stage ? { key: stage.key, label: stage.label } : null;
}

const SUBTASK_LIMIT = 50;
const SUBTASK_COMMENT_LIMIT = 20;

/** GET /tasks/KEY-12 — mã của task, hoặc của subtask giao cho bot (subtask-read.ts: cùng hình dạng, `type` "Subtask", `parent`). */
export async function getTaskDetail(session: AuthzSession, code: string, scopeUserId?: string) {
  const ref = await resolveTaskRef(session, code, scopeUserId);
  if (ref.kind === "subtask") return getSubtaskDetail(session, ref.id);
  const id = ref.id;
  const [row, comments, subtasks, attachments, registry, workflowRows] = await Promise.all([
    db.workItem.findUnique({ where: { id }, select: TASK_SELECT }),
    // Bình luận MỚI NHẤT trước rồi đảo lại cũ → mới (oldestFirst): việc quá COMMENT_LIMIT bình luận vẫn thấy "làm tiếp" / góp ý mới của
    // người (/pending cũng nhìn bình luận mới nhất) — đọc cũ nhất trước thì bot quyết theo lịch sử đã đóng băng.
    db.comment.findMany({ where: { workItemId: id }, orderBy: [...NEWEST_COMMENTS_ORDER], take: COMMENT_LIMIT, select: COMMENT_SELECT }).then(oldestFirst),
    db.subtask.findMany({
      where: { workItemId: id },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      take: SUBTASK_LIMIT,
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        progress: true,
        estimate: true,
        taskNumber: true,
        deadline: true,
        assignee: { select: { id: true, name: true, username: true } },
        comments: { orderBy: [...NEWEST_COMMENTS_ORDER], take: SUBTASK_COMMENT_LIMIT, select: COMMENT_SELECT },
      },
    }),
    db.attachment.findMany({
      where: { workItemId: id },
      orderBy: { createdAt: "asc" },
      take: 50,
      select: { fileName: true, fileUrl: true, mimeType: true, fileSize: true },
    }),
    // Danh sách repo — đọc 1 lần mỗi request (vài chục hàng).
    loadRepoRegistry(),
    loadWorkflows(),
  ]);
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  // Repo hiệu lực: CHỈ repo việc tự khai (repo dùng chung, không mặc định theo space) → rỗng thì Agent Dev hỏi PO chọn repo.
  const effectiveRepos = resolveTaskRepos(row.repoKeys, registry.rows);
  const [questions, assignedBy, direct] = await Promise.all([
    questionsByComment(comments.map((c) => c.id)),
    assignedByOf(row.id, row.assignee?.id ?? null),
    isDirectWorkFor(session.user.id, {
      id: row.id,
      status: row.status,
      assigneeId: row.assignee?.id ?? null,
      typeName: row.workItemType?.name ?? null,
      labels: row.labels.map((l) => l.name),
    }),
  ]);
  // Người có thể hỏi khi cần làm rõ: người tạo, người được giao (trong serializeTask) + chủ / quản lý của space.
  const owners = await spaceOwnersOf(row.space?.id);
  // Ảnh / tệp: chữ giữ dấu [Ảnh n: url] đúng chỗ người chèn; `media` liệt kê đủ để bot tải về xem (qms_download_media).
  const media = mediaCollector();
  const description = media.text(row.description, "mô tả");
  const commentOut = (c: (typeof comments)[number], where: string) => ({
    id: c.id,
    author: c.author.name,
    authorUsername: c.author.username,
    // Người hay bot: để AI biết bình luận nào là của người (chỉ bình luận của người mới tính là duyệt spec).
    authorIsBot: c.author.agentTokens.length > 0,
    createdAt: c.createdAt.toISOString(),
    text: media.text(c.content, where),
  });
  const commentList = comments.map((c) => ({
    ...commentOut(c, `bình luận của ${c.author.name}`),
    // Bộ câu hỏi có lựa chọn (qms_ask_questions) + câu trả lời người đã bấm chọn, nếu bình luận này là câu hỏi.
    question: questions.get(c.id) ?? null,
  }));
  const subtaskList = subtasks.map((s) => {
    const subCode = row.space && s.taskNumber != null ? `${row.space.key}-${s.taskNumber}` : null;
    const label = `subtask ${subCode ?? s.title}`;
    return {
      code: subCode,
      title: s.title,
      status: s.status,
      progress: s.progress,
      estimate: s.estimate,
      deadline: s.deadline ? s.deadline.toISOString().slice(0, 10) : null,
      assignee: s.assignee?.name ?? null,
      assigneeUsername: s.assignee?.username ?? null,
      /** Subtask giao cho chính bot đang gọi — phần việc của bot trong US này. */
      mine: s.assignee?.id === session.user.id,
      description: media.text(s.description, label),
      comments: oldestFirst(s.comments).map((c) => commentOut(c, `bình luận ${label}`)),
    };
  });
  for (const a of attachments) media.attachment(a);
  // Dự án Riêng tư bot không xem được (EXC-1788) → `project` null (việc vẫn trả — G1).
  const [summary] = await hideUnreadableProjects(session, [serializeTask(row)]);
  return {
    ...summary,
    spaceOwners: owners.map((m) => m.name),
    spaceOwnerUsernames: owners.map((m) => m.username),
    url: row.space ? taskUrl(process.env.NEXTAUTH_URL, row.space.id, row.id) : null,
    /** Người THẬT gần nhất giao việc cho người làm hiện tại (lịch sử đổi người làm) — bot giao lại cho người này khi xong. null = không rõ. */
    assignedBy,
    /** true = việc người giao thẳng cho bot gọi (PO / Review / UI/UX / Tester / Research, chưa vào dây chuyền) đang chờ bot làm. */
    direct,
    description,
    /** Hướng dẫn chi tiết cho Agent của người giao (lib/agent/agent-guide-model.ts) — chữ, "" = không có. Bot chỉ đọc, không sửa được. */
    agentGuide: media.text(row.agentGuide, "hướng dẫn chi tiết cho Agent"),
    /** true = người chọn cho agent quay video demo việc này (lib/agent/demo-video-model.ts); mặc định false = không quay. Bot chỉ đọc. */
    demoVideo: row.demoVideo,
    /** Người hẹn agent bắt đầu từ giờ này (ISO; null = làm ngay) — lib/agent/agent-start-model.ts. Trước giờ đó việc không có ở /pending. */
    agentStartAt: row.agentStartAt?.toISOString() ?? null,
    comments: commentList,
    subtasks: subtaskList,
    /** true = US giao cho người khác, bot chỉ được giao subtask → bot CHỈ làm (spec / code / test) phần subtask `mine`. */
    subtaskScope: row.assignee?.id !== session.user.id && subtaskList.some((s) => s.mine),
    /** Chạy / bỏ qua Agent UI/UX + Agent Tester (null = chưa chọn; *Locked = người chọn) — lib/agent/run-checks-model.ts. */
    ...pickRunChecks(row),
    /**
     * Quy trình HIỆU LỰC của việc (lib/agent/workflow-model.ts + workflow-choice-model.ts): { id, name, locked, workType, steps: { spec,
     * code, review, uiux, tester, approve, merge: { enabled, instructions } }, order: [{ id, kind, title, enabled, instructions, doer }],
     * current: { id, title, kind, instructions } | null } — id null = quy trình dựng sẵn; locked = người đã chọn (agent không đổi được).
     * uiux / tester đã gộp ô người khoá / quy trình / lựa chọn agent / nhãn giao-dien (workflow-agent-view.ts).
     */
    workflow: await agentWorkflowView(
      workflowOfItem(workflowRows, {
        typeName: row.workItemType?.name ?? null,
        isSubtask: false,
        labels: row.labels.map((l) => l.name),
        checks: pickRunChecks(row),
        choice: pickWorkflowChoice(row),
      }),
      currentAiState(row.labels.map((l) => l.name)),
      row.aiStep,
    ),
    /** Repo hiệu lực của việc (AgentRepoView[]) — bộ chạy mở / clone đúng các repo này. */
    repos: effectiveRepos.repos,
    /** "task" = việc tự khai, "none" = chưa chọn repo (Agent Dev hỏi PO). Không còn "space" — bỏ repo mặc định theo space. */
    reposSource: effectiveRepos.source,
    media: media.list,
    attachments: attachments.map((a) => ({ fileName: a.fileName, url: a.fileUrl, mimeType: a.mimeType, fileSize: a.fileSize })),
  };
}

/**
 * Task được giao cho một trong `usernames` (bot + chủ bot — xem parseMine). Subtask giao cho họ là việc riêng (subtask-read.ts — Luật
 * nhận), không kéo cả US của người khác vào nữa.
 */
export function mineWhere(usernames: readonly string[]): Prisma.WorkItemWhereInput {
  return { assignee: { username: { in: [...usernames] } } };
}

export async function listTasks(
  session: AuthzSession,
  opts: { state?: string; spaceKey?: string; limit?: number; mine?: string[] | null },
) {
  const state = opts.state?.trim();
  if (state && state !== "*" && !isAiState(state)) throw new AgentApiError(400, `Trạng thái "${state}" không hợp lệ`);
  // Bot ĐÃ DỪNG (Data Hub → Agent Control, OGS-83): không giao việc mới → danh sách rỗng. Việc dở vẫn đọc / cập nhật theo mã việc.
  if (await isAgentStopped(session.user.id)) return [];
  const where: Prisma.WorkItemWhereInput[] = [readableWorkItemWhere(session)];
  where.push(
    !state || state === "*"
      ? { labels: { some: { name: { startsWith: AI_LABEL_PREFIX } } } }
      : { labels: { some: { name: state } } },
  );
  const spaceKey = opts.spaceKey ? opts.spaceKey.trim().toUpperCase() : undefined;
  if (spaceKey) where.push({ space: { key: spaceKey } });
  if (opts.mine) where.push(mineWhere(opts.mine));
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const [rows, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: { AND: where },
      orderBy: [{ createdAt: "asc" }],
      take: limit,
      select: TASK_SELECT,
    }),
    // Subtask giao bot đang trong dây chuyền (cột aiState) — gộp cùng danh sách, cũ nhất trước.
    listPipelineSubtasks(session, { state: state && state !== "*" ? state : undefined, spaceKey, mine: opts.mine, limit }),
  ]);
  return hideUnreadableProjects(session, mergeOldestFirst<TaskSummary>(rows.map(serializeTask), subtasks, limit));
}

/** Giới hạn mặc định cho "việc chưa vào dây chuyền": chỉ task mới tạo gần đây, để agent không kéo cả backlog cũ vào. */
export const UNSTARTED_DEFAULT_DAYS = 30;

/** Sprint "tuần này" (cùng luật với isCurrentSprint): đang chạy, hoặc chưa Start mà khoảng ngày chứa hôm nay (giờ VN); bỏ sprint đã đóng. */
function currentSprintWhere(now = new Date()): Prisma.WorkItemWhereInput {
  const today = vnToday(now);
  return {
    sprint: {
      is: {
        status: { not: "COMPLETED" },
        OR: [{ status: "ACTIVE" }, { startDate: { lte: today }, endDate: { gte: today } }],
      },
    },
  };
}

/**
 * Việc của 1 người mà dây chuyền chưa nhận: được giao cho `assignee` (username), chưa có nhãn `ai:*`, thuộc space Scrum (không đụng
 * deal CRM / ý tưởng Discovery), không phải Epic, không bị plan giữ (notHeldByPlanWhere — lib/projects/plan-item.ts: việc PO đề xuất chờ
 * duyệt / cần sửa / đã bỏ, hoặc nằm trong Epic như vậy, chưa ai được nhận). Cũ nhất trước.
 * - Mặc định: còn TO DO, TẠO hoặc ĐƯỢC GIAO cho người đó trong `sinceDays` ngày. "Được giao" = lịch sử đổi người làm (task_activity
 *   assigneeId) sang người đó trong khoảng ngày — US tạo lâu rồi mà mới giao (vd người giao thẳng cho Agent Dev, luồng 2) vẫn nhận.
 *   Không dùng updatedAt: kéo sắp xếp backlog cũng đổi updatedAt → kéo cả backlog cũ vào.
 * - `currentSprint`: nằm trong sprint tuần này (currentSprintWhere), chưa DONE — không giới hạn ngày tạo (US cũ kéo vào sprint vẫn nhận).
 */
export async function listUnstartedTasks(
  session: AuthzSession,
  opts: { assignee: string; spaceKey?: string; sinceDays?: number; limit?: number; currentSprint?: boolean },
) {
  // Bot ĐÃ DỪNG (OGS-83): không nhận việc mới.
  if (await isAgentStopped(session.user.id)) return [];
  const days = Math.min(Math.max(opts.sinceDays ?? UNSTARTED_DEFAULT_DAYS, 1), 365);
  const since = new Date(Date.now() - days * 86_400_000);
  const assigneeId = (await db.user.findUnique({ where: { username: opts.assignee }, select: { id: true } }))?.id;
  const currentSprint = opts.currentSprint === true;
  const recent: Prisma.WorkItemWhereInput[] = [
    { createdAt: { gte: since } },
    ...(assigneeId ? [{ activities: { some: { field: "assigneeId", newValue: assigneeId, createdAt: { gte: since } } } }] : []),
  ];
  const where: Prisma.WorkItemWhereInput[] = [
    readableWorkItemWhere(session),
    { labels: { none: { name: { startsWith: AI_LABEL_PREFIX } } } },
    { space: { type: "SCRUM" } },
    { NOT: { workItemType: { is: { name: EPIC_TYPE_NAME } } } },
    notHeldByPlanWhere(),
    // Hẹn "Agent bắt đầu từ" ở tương lai → bot chưa nhận (lib/agent/agent-start-model.ts).
    agentReadyWhere(new Date()),
    currentSprint
      ? { AND: [currentSprintWhere(), { status: OPEN_STATUS }], assignee: { username: opts.assignee } }
      : // Chưa Xong (cả "Đang làm": người hay kéo sang Đang làm rồi mới giao bot — EXC-1296 kẹt vì vậy 2026-11-17).
        { assignee: { username: opts.assignee }, status: OPEN_STATUS, OR: recent },
  ];
  const spaceKey = opts.spaceKey ? opts.spaceKey.trim().toUpperCase() : undefined;
  if (spaceKey) where.push({ space: { key: spaceKey } });
  // Quy trình của việc: bot Dev không thấy việc mà quy trình áp cho nó tắt bước Dev, bot PO tương tự với bước PO
  // (lib/agent/workflow-choice-model.ts — việc đã chọn quy trình theo quy trình đó, chưa chọn theo mặc định của loại).
  const [step, workflowRows] = await Promise.all([unstartedStepOf(assigneeId), loadWorkflows()]);
  const typeFilter = step ? stepEnabledWhere(workflowRows, step) : null;
  if (typeFilter) where.push(typeFilter);
  const subtaskFilter = step ? stepEnabledSubtaskWhere(workflowRows, step) : null;
  const limit = Math.min(Math.max(opts.limit ?? 5, 1), 20);
  const [rows, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: { AND: where },
      orderBy: [{ createdAt: "asc" }],
      take: limit,
      select: TASK_SELECT,
    }),
    // Subtask giao thẳng cho người đó (Luật nhận — việc cha không giao chính họ): luật space / Epic / plan / sprint lấy từ việc cha.
    assigneeId
      ? listUnstartedSubtasks(session, {
          botId: assigneeId,
          since,
          currentSprint,
          parentWhere: currentSprint
            ? [notHeldByPlanWhere(), currentSprintWhere(), agentReadyWhere(new Date())]
            : [notHeldByPlanWhere(), agentReadyWhere(new Date())],
          spaceKey,
          limit,
          ...(subtaskFilter ? { subtaskWhere: subtaskFilter } : {}),
        })
      : [],
  ]);
  return hideUnreadableProjects(session, mergeOldestFirst<TaskSummary>(rows.map(serializeTask), subtasks, limit));
}

/**
 * Space bot vào được + vai trò của bot ở đó (theo phân quyền trên OS: Users → Agent AI). Bot toàn quyền (vai trò hệ thống ADMIN) →
 * MỌI space, role "admin" (đọc / tạo / sửa / xoá việc như Admin); bot khác → space mình là thành viên, role = vai trò trong space.
 */
export async function listAgentSpaces(session: AuthzSession) {
  const admin = isSystemAdmin(session);
  const rows = await db.space.findMany({
    // OGS-148: bot (kể cả toàn quyền) không bao giờ thấy space HR & FIN.
    // OGS-146: space loại Dự án mà người gọi thiếu quyền "Xem Dự án & Công việc" → không liệt kê (như mọi chỗ khác).
    where: {
      AND: [admin ? {} : { members: { some: { userId: session.user.id } }, AND: [allowedSpaceWhere(session)] }, { type: { not: "HR_FIN" } }],
    },
    orderBy: { key: "asc" },
    select: {
      key: true,
      name: true,
      type: true,
      members: { where: { userId: session.user.id }, select: { spaceRole: { select: { key: true, name: true } } }, take: 1 },
    },
  });
  return rows.map(({ members, ...space }) => {
    const role = members[0]?.spaceRole ?? null;
    return { ...space, role: admin ? "admin" : (role?.key ?? "member"), roleName: admin ? "Toàn quyền (Admin)" : (role?.name ?? "Thành viên") };
  });
}

/**
 * Duyệt MỌI việc bot xem được (GET /tasks?all=1 — lib/agent/task-browse.ts), mới cập nhật trước. Khác listTasks (chỉ việc có nhãn ai:*):
 * cho trợ lý hỏi tình hình bất kỳ space nào bot vào được. `q` = chữ trong tiêu đề, hoặc đúng mã KEY-12.
 */
export async function browseTasks(session: AuthzSession, query: BrowseQuery) {
  const where: Prisma.WorkItemWhereInput[] = [readableWorkItemWhere(session)];
  if (query.spaceKey) where.push({ space: { key: query.spaceKey } });
  if (query.statuses.length > 0) where.push({ status: { in: query.statuses } });
  if (query.assignee) where.push(query.assignee === "none" ? { assigneeId: null } : { assignee: { username: query.assignee } });
  if (query.currentSprint) where.push(currentSprintWhere());
  if (query.q) {
    const code = parseTaskCode(query.q);
    const displayCode = normalizeTaskCode(query.q);
    const byTitle: Prisma.WorkItemWhereInput = { title: { contains: query.q, mode: "insensitive" } };
    // Tìm được bằng cả mã TASK-#### và mã cũ KEY-12 (OGS-35).
    const byCode: Prisma.WorkItemWhereInput[] = [
      ...(code ? [{ taskNumber: code.number, space: { key: code.key } }] : []),
      ...(displayCode ? [{ taskCode: displayCode }] : []),
    ];
    where.push(byCode.length > 0 ? { OR: [byTitle, ...byCode] } : byTitle);
  }
  const rows = await db.workItem.findMany({
    where: { AND: where },
    orderBy: [{ updatedAt: "desc" }],
    take: query.limit,
    select: TASK_SELECT,
  });
  return hideUnreadableProjects(session, rows.map(serializeTask));
}

/** Bình luận `commentId` là của NGƯỜI (không phải bot) viết trên việc (bình luận của subtask theo subtaskId — commentScope). */
async function isHumanComment(ref: TaskRef, commentId: unknown): Promise<boolean> {
  if (typeof commentId !== "string" || commentId.length === 0 || commentId.length > 40) return false;
  const comment = await db.comment.findFirst({
    where: { id: commentId, ...commentScope(ref) },
    select: { author: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
  });
  return !!comment && comment.author.agentTokens.length === 0;
}

/** Bình luận `commentId` là của NGƯỜI (không phải bot) viết trên việc và có cụm "duyệt spec". */
async function hasHumanApproval(ref: TaskRef, commentId: unknown): Promise<boolean> {
  if (typeof commentId !== "string" || commentId.length === 0 || commentId.length > 40) return false;
  const comment = await db.comment.findFirst({
    where: { id: commentId, ...commentScope(ref) },
    select: { content: true, author: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
  });
  if (!comment || comment.author.agentTokens.length > 0) return false;
  return isApprovalText(htmlToText(comment.content));
}

/** Bình luận "thật" mới nhất của bot trên việc (bỏ qua "🤖 AI · ĐÃ NHẬN") — mốc người phải lên tiếng sau đó mới gỡ "Cần người". */
async function lastRealBotComment(ref: TaskRef): Promise<{ createdAt: Date } | undefined> {
  const botComments = await db.comment.findMany({
    where: { ...commentScope(ref), author: { agentTokens: { some: {} } } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { createdAt: true, content: true },
  });
  return botComments.find((c) => !htmlToText(c.content).trimStart().startsWith(ACK_PREFIX));
}

/**
 * Bình luận `commentId` là của NGƯỜI và viết SAU bình luận "thật" mới nhất của bot trên việc (bỏ qua "🤖 AI · ĐÃ NHẬN") — tức người đã
 * phản hồi lần bot báo kẹt. Dùng để cho việc thoát "Cần người" (NEEDS_HUMAN): AI không tự gỡ kẹt khi chưa có người lên tiếng.
 */
async function isHumanResumeComment(ref: TaskRef, commentId: unknown): Promise<boolean> {
  if (typeof commentId !== "string" || commentId.length === 0 || commentId.length > 40) return false;
  const comment = await db.comment.findFirst({
    where: { id: commentId, ...commentScope(ref) },
    select: { createdAt: true, author: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
  });
  if (!comment || comment.author.agentTokens.length > 0) return false;
  const lastBot = await lastRealBotComment(ref);
  return !lastBot || comment.createdAt > lastBot.createdAt;
}

export interface TransitionInput {
  to: string;
  /** Trạng thái người gọi tin là đang có — lệch (người / AI khác đã đổi) → 409. Dùng để NHẬN VIỆC không đụng hàng. */
  from?: string | null;
  /** Bắt buộc khi đi cho `ai:spec-san-sang` (trừ token autoApproveSpec): id bình luận "DUYỆT SPEC" của người.
   *  Bắt buộc khi đi cho `ai:xong` (trừ từ `ai:dang-gop`): id bình luận của NGƯỜI xác nhận test đạt (vd câu trả lời "Đạt" bấm chọn). */
  approvalCommentId?: unknown;
  /** Token được tự chốt spec (AgentToken.autoApproveSpec). */
  autoApproveSpec?: boolean;
  /** Token canPlan (Agent PO) — cạnh "chưa có nhãn → ai:spec-san-sang" khi vừa đưa mục Discovery "Làm ngay" vào dự án. */
  canPlan?: boolean;
}

/**
 * Đổi trạng thái dây chuyền AI của việc (work item: đúng 1 nhãn `ai:*`; subtask giao thẳng cho bot: cột aiState). Khoá dòng việc trong
 * transaction để 2 AI không nhận trùng (`from` lệch → 409).
 */
export async function transitionTask(session: AuthzSession, code: string, input: TransitionInput) {
  if (!isAiState(input.to)) throw new AgentApiError(400, `Trạng thái đích "${input.to}" không hợp lệ`);
  const to: AiState = input.to;
  if (input.from != null && input.from !== "" && !isAiState(input.from)) throw new AgentApiError(400, `Trạng thái "${input.from}" không hợp lệ`);
  const found = await resolveTaskRef(session, code);
  const { spaceId } = await editableRef(session, found);
  const ref: TaskRef = { ...found, spaceId };
  const botId = session.user.id;

  const result = await db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const current = await readAiState(tx, ref);
    if (stateMismatch(input.from, current)) {
      throw new AgentApiError(409, `Task đã đổi trạng thái (hiện là ${current ?? "chưa có"}) — nạp lại rồi thử tiếp`);
    }
    if (current === to) return { from: current, to, step: null };
    // Nhận việc đã có spec (ai:spec-san-sang → ai:dang-code): bot Dev rảnh có thể vừa nhận thay (dev-takeover.ts đổi người làm) → bot Dev
    // cũ không còn là người làm thì không nhận nữa, tránh 2 bot cùng code 1 việc.
    if (current === AI_STATES.SPEC_READY && to === AI_STATES.CODING) {
      const taken = await claimedByOtherDev(tx, ref, botId);
      if (taken) throw new AgentApiError(409, taken);
    }
    // Con trỏ bước tự thêm (ai_step): có nghĩa ở ai:cho-buoc-agent / ai:cho-nguoi và lúc kẹt từ đó (ai:can-nguoi giữ con trỏ).
    const pointer = isPointerState(current) || current === AI_STATES.NEEDS_HUMAN ? await readAiStep(tx, ref) : null;
    // Quy trình của việc (lib/agent/workflow-flow-model.ts): bước tắt → bot không nhận bước đó; đi TỚI chỉ đúng bước kế OS tính (nhảy qua
    // bước tắt, vào bước tự thêm, rời Chờ duyệt code khi người duyệt tắt); đi tới sai thứ tự → 409. Chỉ đọc khi cạnh có thể liên quan.
    const wf = touchesWorkflow(current, to) ? await workflowForRef(tx, ref) : null;
    const claimBlocked = wf ? workflowClaimBlock(wf, current, to) : null;
    if (claimBlocked) throw new AgentApiError(409, claimBlocked);
    const verdict = wf ? workflowEdge(wf, current, to, pointer) : "other";
    if (wf && verdict === "wrong-order") throw new AgentApiError(409, wrongOrderMessage(wf, current, to, pointer));
    // Bước giao riêng cho 1 bot (quy trình "Ai làm") → chỉ bot đó rời bước (báo kẹt thì bot nào cũng được).
    if (wf && to !== AI_STATES.NEEDS_HUMAN) await assertStepBot(tx, wf, current, pointer, botId);
    const workflowEdgeOpen = wf !== null && verdict === "next" && botMayLeave(wf, current);
    // Chờ duyệt code / bước NGƯỜI tự thêm: chỉ NGƯỜI (Duyệt code / Góp ý — src/actions/code-review.ts; Xong / Trả lại —
    // src/actions/human-step.ts) đưa việc đi tiếp; bot nào cũng chỉ báo kẹt được — trừ Chờ duyệt code khi quy trình tắt người duyệt.
    if (isHumanOnlyEdge(current, to) && !workflowEdgeOpen) {
      throw new AgentApiError(
        403,
        current === AI_STATES.HUMAN_STEP
          ? "Việc đang chờ NGƯỜI làm bước của quy trình (bấm Xong / Trả lại trên trang việc) — bot không làm bước này"
          : 'Chỉ người duyệt code (PIC dự án / người tạo việc / admin) đưa US rời "Chờ duyệt code" — bot không duyệt code',
      );
    }
    // Việc CHƯA vào làm bị plan giữ (việc PO đề xuất / Epic cha chờ duyệt, cần sửa, đã bỏ): không đi tiếp bằng /state (chỉ người "Duyệt"
    // việc đưa sang ai:spec-san-sang); việc đã vào làm (ai:spec-san-sang trở đi) đi tiếp bình thường.
    const stuckFrom = current === AI_STATES.NEEDS_HUMAN ? await stuckFromOf(tx, ref) : undefined;
    // Kẹt lúc chờ duyệt code / đang gộp: làm tiếp chỉ về ai:cho-duyet-code (không để ai:cho-test → ai:xong bỏ qua PIC duyệt + gộp).
    const resumeBlocked = current === AI_STATES.NEEDS_HUMAN ? stuckResumeBlockReason(stuckFrom, to) : null;
    if (resumeBlocked) throw new AgentApiError(409, resumeBlocked);
    // Đường cũ "chờ người test" (việc không có nhánh): không được nhảy qua bước tự thêm còn bật / người duyệt được chỉ định phía sau
    // (kể cả làm tiếp sau kẹt — tính từ bước lúc kẹt).
    const testingBlocked = wf && to === AI_STATES.TESTING ? testingPathBlock(wf, current === AI_STATES.NEEDS_HUMAN ? (stuckFrom ?? null) : current, pointer) : null;
    if (testingBlocked) throw new AgentApiError(409, testingBlocked);
    // Agent PO vừa đưa mục Discovery người quyết "Làm ngay" vào dự án (Epic cha + spec PO viết) → Spec sẵn sàng không qua "DUYỆT SPEC"
    // (người đã quyết làm; spec mục 4.5). Kiểm xong mới mở cạnh (lib/discovery-queue.ts adoptTransitionAllowed). Chỉ work item. Người đã
    // quyết làm → không qua duyệt việc PO đề xuất (kể cả khi đưa vào Epic PO còn chờ duyệt) — trừ khi việc / Epic cha đã bị bỏ.
    const adoptDiscovery =
      ref.kind === "workItem" && current === null && to === AI_STATES.SPEC_READY && (await isAdoptTransition(tx, ref.id, botId, input.canPlan));
    const held = planHoldReason(await planHoldOf(tx, ref), current, to, stuckFrom, { adopt: adoptDiscovery });
    if (held) throw new AgentApiError(403, held);
    // Luồng 2: NGƯỜI giao thẳng việc cho bot → bot nhận code ngay (chưa có trạng thái → ai:dang-code). Kiểm xong mới mở cạnh (directAssign).
    const directAssign = current === null && to === AI_STATES.CODING;
    if (directAssign) {
      const reason = directAssignBlockReason(await directAssignFacts(tx, ref, botId));
      if (reason) throw new AgentApiError(403, reason);
    }
    if (!canTransition(current, to, { autoApproveSpec: input.autoApproveSpec, directAssign, adoptDiscovery, workflowEdge: workflowEdgeOpen })) {
      throw new AgentApiError(409, `Không đi được từ "${current ?? "chưa có"}" sang "${to}"`);
    }
    // Vào bước tự thêm: đi tới → bước kế OS tính; làm tiếp sau kẹt → bước con trỏ giữ lúc kẹt (phải còn trong quy trình, đúng loại).
    const step = wf && isPointerState(to) ? enteredStep(wf, current, to, pointer, verdict) : null;
    // Xong: cần bình luận NGƯỜI xác nhận test đạt — trừ khi đang gộp (người đã bấm Duyệt code, bộ chạy Dev gộp xong) hoặc quy trình của
    // việc tắt cả người duyệt lẫn gộp (bước kiểm cuối đạt → Xong, cạnh workflowEdge).
    if (needsHumanDoneComment(current, to) && !workflowEdgeOpen && !(await isHumanComment(ref, input.approvalCommentId))) {
      throw new AgentApiError(403, 'Chỉ chuyển sang "Xong" khi NGƯỜI đã xác nhận test đạt — truyền approvalCommentId của bình luận đó');
    }
    // Thoát "Cần người": phải có bình luận của NGƯỜI viết sau lần bot báo kẹt (thay cho "DUYỆT SPEC" khi quay lại Spec sẵn sàng).
    const resuming = current === AI_STATES.NEEDS_HUMAN && to !== AI_STATES.NEEDS_HUMAN;
    if (resuming && !(await isHumanResumeComment(ref, input.approvalCommentId))) {
      throw new AgentApiError(403, 'Task đang "Cần người": chỉ làm tiếp khi NGƯỜI đã bình luận sau lần bot báo kẹt — truyền approvalCommentId của bình luận đó');
    }
    if (to === AI_STATES.SPEC_READY && !resuming && !adoptDiscovery && !input.autoApproveSpec && !(await hasHumanApproval(ref, input.approvalCommentId))) {
      throw new AgentApiError(403, 'Chỉ chuyển sang "Spec sẵn sàng" khi NGƯỜI đã bình luận "DUYỆT SPEC" — truyền approvalCommentId của bình luận đó');
    }
    // Báo kẹt giữ con trỏ (làm tiếp về đúng bước); trạng thái khác ngoài 2 trạng thái chung → bỏ con trỏ.
    const nextPointer = step ? step.id : to === AI_STATES.NEEDS_HUMAN ? pointer : null;
    const skipText = wf && workflowEdgeOpen ? skipComment(wf, current, to, pointer) : null;
    const done = await applyBotTransition(tx, ref, botId, { from: current, to, pointer, nextPointer, skipText });
    return { from: current, to, step: step && stepRef(step), ...done };
  });
  await notifyAfterTransition(ref, botId, code, result.from, result.to);
  return { code, ...result };
}

/** Bước trả về cho bot: `{ id, title, kind }`. */
export function stepRef(step: EffectiveStepView): { id: string; title: string; kind: EffectiveStepView["kind"] } {
  return { id: step.id, title: step.title, kind: step.kind };
}

/** Bước tự thêm việc vào khi đi `to` (trạng thái chung): đi tới → bước kế; làm tiếp sau kẹt → bước con trỏ (còn, đúng loại, đang bật). */
function enteredStep(wf: EffectiveWorkflow, from: AiState | null, to: AiState, pointer: string | null, verdict: string): EffectiveStepView {
  if (verdict === "next") {
    const src = sourceStepId(from, pointer);
    const step = src ? nextTarget(wf, src)?.step : null;
    if (step) return step;
  }
  const resumed = from === AI_STATES.NEEDS_HUMAN ? resumableStep(wf, to, pointer) : null;
  if (!resumed) throw new AgentApiError(409, "Bước việc đứng lúc kẹt không còn trong quy trình (hoặc đã tắt) — làm tiếp về Dev hoặc nhờ người xử lý");
  return resumed;
}

/** Câu 409 khi đi tới sai bước kế: ghi rõ bước kế quy trình tính. */
function wrongOrderMessage(wf: EffectiveWorkflow, from: AiState | null, to: AiState, pointer: string | null): string {
  const src = sourceStepId(from, pointer);
  const next = src ? nextTarget(wf, src) : null;
  if (!next) return `Bước việc đang đứng không còn trong quy trình "${wf.name}" — báo "Cần người" để người xử lý`;
  const where = next.step ? `"${next.step.title}" (${next.state})` : `"Xong" (${AI_STATES.DONE})`;
  return `Không đi được từ "${from ?? "chưa có"}" sang "${to}" — theo quy trình "${wf.name}", bước kế là ${where}`;
}

/** Bước đang rời giao riêng cho 1 bot (review / uiux / tester / bước agent tự thêm) mà người gọi là bot khác → 409. */
export async function assertStepBot(
  client: Prisma.TransactionClient,
  wf: EffectiveWorkflow,
  from: AiState | null,
  pointer: string | null,
  callerId: string,
): Promise<void> {
  const assigned = stepBotOf(wf, from, pointer);
  if (!assigned || assigned === callerId) return;
  const name = (await userNames([assigned], client)).get(assigned) ?? "bot khác";
  throw new AgentApiError(409, `Bước này giao cho ${name} — bot khác không đưa việc đi tiếp được`);
}

export interface BotTransition {
  from: AiState | null;
  to: AiState;
  /** Con trỏ bước tự thêm trước / sau khi đổi. */
  pointer: string | null;
  nextPointer: string | null;
  /** Bình luận server tự ghi (bỏ người duyệt / gộp) — null = không. */
  skipText: string | null;
}

/**
 * Ghi 1 lần đổi bước của BOT (đã kiểm hết luật, trong transaction đã khoá dòng): con trỏ + lịch sử "aiStep", nhãn / cột trạng thái +
 * lịch sử "aiState", bình luận bỏ người duyệt / gộp, đồng bộ trạng thái việc / subtask (Đang làm, Xong). Dùng chung /state và /advance.
 */
export async function applyBotTransition(tx: Prisma.TransactionClient, ref: TaskRef, botId: string, t: BotTransition) {
  const { from: current, to } = t;
  await writeAiStep(tx, ref, botId, t.pointer, t.nextPointer);
  await writeAiState(tx, ref, to);
  // Mọi lần đổi bước đều ghi lịch sử việc: biết việc chờ ở bước hiện tại từ lúc nào ("Chờ tôi", Agent Control); báo kẹt thì trạng
  // thái ngay trước lúc kẹt nằm ở oldValue — lúc làm tiếp, luật giữ việc (planHoldReason) đọc lại (stuckFromOf).
  await logActivity(tx, ref, botId, AI_STATE_FIELD, current, to);
  // Bỏ bước người duyệt / gộp theo quy trình → ghi rõ trên việc (ai đọc cũng biết không ai duyệt code).
  if (t.skipText) await tx.comment.create({ data: { ...commentScope(ref), authorId: botId, content: plainTextToHtml(t.skipText) }, select: { id: true } });
  // Làm tiếp sau "Cần người" mà người đã chuyển việc sang Done (bình luận "làm tiếp" trên việc đã đóng — PO đọc): mở lại Đang làm, không
  // thì /pending bỏ qua việc DONE và Dev không bao giờ nhận.
  const reopened = current === AI_STATES.NEEDS_HUMAN && isWorkingState(to) ? await reopenDoneItem(tx, ref, botId) : false;
  if (ref.kind === "subtask") return { ...(await syncSubtaskStatus(tx, ref, botId, to)), ...(reopened && { reopened }) };
  // Gộp code xong (Đang gộp → Xong / bước người sau gộp) → 1 lần gộp / repo của việc, chờ phát hành (lib/agent/release-merges.ts).
  if (isMergeSuccess(current, to)) await recordMerges(tx, ref.id);
  // Xong mà còn repo chưa phát hành → giữ IN PROGRESS ("Chờ phát hành"); bản phát hành repo cuối cùng tự Done việc (lib/agent/release.ts).
  // Subtask của bot cũng chờ theo việc cha.
  if (to === AI_STATES.DONE && (await hasPendingRelease(tx, ref.id))) return { releasePending: true };
  if (to === AI_STATES.DONE) {
    const done = await finishAiDone(tx, ref, botId, botId);
    return { ...(done.status && { status: done.status }), ...(done.subtasksUpdated > 0 && { subtasksUpdated: done.subtasksUpdated }) };
  }
  const subtasks = await syncBotSubtasks(tx, ref.id, botId, to);
  // Agent bắt tay làm (PO phân tích, Dev code, Review / UI-UX / Tester kiểm… — mọi bước trừ ai:moi / Xong / Cần người) → việc đang
  // TO DO thành IN PROGRESS như người kéo thẻ (bảng / báo cáo thấy đang làm). Bot chỉ làm subtask của việc người khác → chỉ subtask
  // của bot đổi (syncBotSubtasks), việc cha để người.
  const status = isWorkingState(to) && !subtasks.scope ? await markInProgress(tx, ref, botId) : undefined;
  return { ...(status && { status }), ...(subtasks.changed > 0 && { subtasksUpdated: subtasks.changed }), ...(reopened && { reopened, status: "IN_PROGRESS" as const }) };
}

/**
 * Việc (work item) thật sự Xong khi ở ai:xong và không còn gì chờ phát hành: subtask của bot `botId` Xong; việc Xong khi bot làm cả US
 * (hoặc không có bot), hoặc checklist đủ 100% — US của người khác mà bot chỉ làm subtask thì việc cha chỉ Xong khi MỌI subtask đã 100%
 * (luật checklist như người bấm, owner 2026-11-03). Dùng chung: bot đi ai:xong, người đưa sang ai:xong (settleAiDone), bản phát hành
 * cuối cùng của việc (lib/agent/release.ts). `actorId` = người / bot ghi lịch sử "status".
 */
export async function finishAiDone(
  tx: Prisma.TransactionClient,
  ref: Extract<TaskRef, { kind: "workItem" }>,
  actorId: string,
  botId: string | null,
): Promise<{ status?: "DONE" | "bug-open"; subtasksUpdated: number }> {
  const subtasks = botId ? await syncBotSubtasks(tx, ref.id, botId, AI_STATES.DONE) : { scope: false, changed: 0 };
  const status = !subtasks.scope || (await checklistDone(tx, ref.id)) ? await markDone(tx, ref, actorId) : "unchanged";
  return { ...(status !== "unchanged" && { status }), subtasksUpdated: subtasks.changed };
}

/**
 * Vừa sang bước chờ NGƯỜI → báo người phải xử lý sau khi đã lưu (lỗi chỉ ghi log): "Cần người" (PIC dự án / người tạo việc…), "Chờ
 * duyệt code" (người được duyệt — kể cả lúc gộp hỏng trả về / làm tiếp sau kẹt về bước này), bước NGƯỜI tự thêm (người làm bước).
 */
export async function notifyAfterTransition(ref: TaskRef, actorId: string, code: string, from: AiState | null, to: AiState): Promise<void> {
  const target = ref.kind === "subtask" ? { workItemId: ref.parentId, subtaskId: ref.id } : { workItemId: ref.id };
  if (to === AI_STATES.HUMAN_STEP) {
    // Bước người → bước người kế tiếp (cùng trạng thái chung) vẫn phải báo người làm bước mới.
    await notifyHumanStepOf(ref, target, actorId, code);
    return;
  }
  if (from === to) return;
  if (to === AI_STATES.NEEDS_HUMAN) await notifyNeedsHuman(target, actorId, code, from);
  if (to === AI_STATES.CODE_REVIEW) await notifyCodeReview(target, actorId, code);
}

/** Báo người làm bước NGƯỜI mà việc đang đứng (con trỏ hiện tại). Lỗi chỉ ghi log (notifyHumanStep). */
export async function notifyHumanStepOf(ref: TaskRef, target: { workItemId: string; subtaskId?: string }, actorId: string, code: string): Promise<void> {
  try {
    const [wf, pointer] = await Promise.all([workflowForRef(db, ref), readAiStep(db, ref)]);
    const step = wf.order.find((s) => s.id === pointer && s.kind === "human");
    if (step) await notifyHumanStep(target, actorId, code, { title: step.title, instructions: step.instructions, personId: step.doer.personId ?? null });
  } catch (err) {
    console.error("[human-step-notify]", code, err);
  }
}

/** Cạnh có thể dính quy trình: rời Đang code / bước kiểm / duyệt / gộp / bước tự thêm, vào bước tự thêm, Dev nhận code, PO mở vòng viết yêu cầu. */
const WORKFLOW_SOURCES: readonly AiState[] = [
  AI_STATES.CODING,
  AI_STATES.REVIEW,
  AI_STATES.UIUX,
  AI_STATES.QA,
  AI_STATES.CODE_REVIEW,
  AI_STATES.MERGING,
  AI_STATES.AGENT_STEP,
  AI_STATES.HUMAN_STEP,
];

function touchesWorkflow(from: AiState | null, to: AiState): boolean {
  if (to === AI_STATES.NEEDS_HUMAN) return false;
  if (from !== null && WORKFLOW_SOURCES.includes(from)) return true;
  if (isPointerState(to) || to === AI_STATES.TESTING) return true;
  return to === AI_STATES.CODING || to === AI_STATES.NEW || (from === AI_STATES.NEW && to === AI_STATES.ANALYZING);
}

/**
 * Việc vừa sang ai:xong do NGƯỜI (Duyệt code khi quy trình tắt bước gộp — actions/code-review.ts): như bot đi ai:xong ở transitionTask —
 * subtask Xong (+ việc cha tự Xong khi mọi subtask 100%); work item giao bot: subtask của bot Xong, việc Xong khi bot làm cả US hoặc
 * checklist đủ 100%; work item giao người / chưa giao: việc Xong.
 */
export async function settleAiDone(tx: Prisma.TransactionClient, ref: TaskRef, userId: string): Promise<void> {
  if (ref.kind === "subtask") {
    await syncSubtaskStatus(tx, ref, userId, AI_STATES.DONE);
    return;
  }
  // Còn repo chưa phát hành (đã gộp trước bước người sau gộp, vd "Deploy dev") → giữ IN PROGRESS, bản phát hành tự Done.
  if (await hasPendingRelease(tx, ref.id)) return;
  await finishAiDone(tx, ref, userId, await assigneeBotOf(tx, ref.id));
}

/** Người làm việc nếu là bot (có token agent); không thì null. */
export async function assigneeBotOf(tx: Prisma.TransactionClient, workItemId: string): Promise<string | null> {
  const row = await tx.workItem.findUnique({
    where: { id: workItemId },
    select: { assignee: { select: { id: true, agentTokens: BOT_MARK } } },
  });
  return row?.assignee && row.assignee.agentTokens.length > 0 ? row.assignee.id : null;
}

/**
 * Subtask giao thẳng cho bot đổi bước: bước đang làm → subtask TO DO thành Đang làm; Xong → subtask Xong (100%, còn lại 0) rồi việc cha
 * tự Xong nếu mọi subtask đã 100% (luật checklist — parentCompletesAfterSubtaskDone). Có lịch sử subtask_activity / task_activity.
 */
async function syncSubtaskStatus(
  tx: Prisma.TransactionClient,
  ref: Extract<TaskRef, { kind: "subtask" }>,
  botId: string,
  to: AiState,
): Promise<{ status?: "DONE" | "IN_PROGRESS"; parentStatus?: "DONE" | "bug-open" }> {
  const parent = await tx.workItem.findUnique({
    where: { id: ref.parentId },
    select: { status: true, subtasks: { select: { id: true, status: true, progress: true } } },
  });
  const sub = parent?.subtasks.find((s) => s.id === ref.id);
  const next = sub ? workStatusAfter(to, sub.status) : null;
  if (!parent || !sub || !next) return {};
  if (next === "IN_PROGRESS") return (await markInProgress(tx, ref, botId)) === "IN_PROGRESS" ? { status: next } : {};
  const done = await markDone(tx, ref, botId);
  if (done !== "DONE") return {};
  if (!parentCompletesAfterSubtaskDone(parent.status, parent.subtasks, ref.id)) return { status: "DONE" };
  const parentDone = await markDone(tx, { kind: "workItem", id: ref.parentId, spaceId: ref.spaceId }, botId);
  return { status: "DONE", ...(parentDone !== "unchanged" && { parentStatus: parentDone }) };
}

const BOT_MARK = { select: { id: true }, take: 1 } as const;

/**
 * Lý do bot Dev gọi không được nhận việc đã có spec vì người làm hiện tại là bot Dev KHÁC (claimBlockReason — dev-takeover-model.ts);
 * null = được. Đọc trong transaction đã khoá dòng việc (takeover cũng khoá dòng này). Bot gọi là người làm / việc chưa giao ai → không
 * cần tra hồ sơ vai.
 */
async function claimedByOtherDev(tx: Prisma.TransactionClient, ref: TaskRef, botId: string): Promise<string | null> {
  const select = { assigneeId: true } as const;
  const row =
    ref.kind === "subtask"
      ? await tx.subtask.findUnique({ where: { id: ref.id }, select })
      : await tx.workItem.findUnique({ where: { id: ref.id }, select });
  const assigneeId = row?.assigneeId ?? null;
  if (assigneeId === null || assigneeId === botId) return null;
  const devBotIds = await devBotIdsAmong(tx, [botId, assigneeId]);
  return claimBlockReason({ from: AI_STATES.SPEC_READY, to: AI_STATES.CODING, callerId: botId, assigneeId, devBotIds });
}

async function isAdoptTransition(tx: Prisma.TransactionClient, workItemId: string, botId: string, canPlan: boolean | undefined): Promise<boolean> {
  if (!canPlan) return false;
  const facts = await adoptTransitionFacts(tx, workItemId);
  return facts !== null && adoptTransitionAllowed({ ...facts, canPlan, botId });
}

/** Field lịch sử việc khi đổi trạng thái dây chuyền AI (như src/actions/code-review.ts, project-plan.ts). */
const AI_STATE_FIELD = "aiState";

/**
 * Trạng thái AI ngay trước lần báo kẹt gần nhất (dòng lịch sử transitionTask ghi khi sang ai:can-nguoi — task_activity | subtask_activity;
 * oldValue null = chưa có trạng thái). undefined = không có dòng nào (kẹt trước khi server ghi lịch sử) hoặc giá trị lạ — luật giữ plan
 * coi là không rõ, giữ lại.
 */
export async function stuckFromOf(tx: Prisma.TransactionClient, ref: TaskRef): Promise<AiState | null | undefined> {
  const where = { field: AI_STATE_FIELD, newValue: AI_STATES.NEEDS_HUMAN };
  const args = { orderBy: { createdAt: "desc" }, select: { oldValue: true } } as const;
  const row =
    ref.kind === "subtask"
      ? await tx.subtaskActivity.findFirst({ where: { subtaskId: ref.id, ...where }, ...args })
      : await tx.taskActivity.findFirst({ where: { workItemId: ref.id, ...where }, ...args });
  if (!row) return undefined;
  if (row.oldValue === null) return null;
  return isAiState(row.oldValue) ? row.oldValue : undefined;
}

const PLAN_STATE_SELECT = { planState: true, parent: { select: { planState: true } } } as const;

/**
 * plan_state của việc + Epic cha (luật giữ — lib/agent/direct-assign.ts PlanHold). Subtask: của việc cha + Epic của việc cha (subtask
 * không có plan_state riêng).
 */
async function planHoldOf(tx: Prisma.TransactionClient, ref: TaskRef): Promise<PlanHold> {
  const row = await tx.workItem.findUnique({ where: { id: ref.kind === "subtask" ? ref.parentId : ref.id }, select: PLAN_STATE_SELECT });
  return { planState: toPlanItemState(row?.planState), parentPlanState: toPlanItemState(row?.parent?.planState) };
}

/**
 * Sự kiện cho luật nhận thẳng (lib/agent/direct-assign.ts), đọc trong transaction đã khoá dòng việc:
 * - người giao = người đổi người làm sang bot GẦN NHẤT (lịch sử field "assigneeId" của việc — task_activity | subtask_activity); bot Dev
 *   nhận thay việc của bot Dev khác → lần theo người đã giao cho bot trước (assignment-chain.ts). Không có dòng nào (việc tạo sẵn người
 *   làm) → người tạo việc / subtask (reporterId). Bot = user có token (agentTokens), như mọi chỗ khác trong file này.
 * - plan: planHoldOf. Subtask không bao giờ là Epic.
 */
async function directAssignFacts(tx: Prisma.TransactionClient, ref: TaskRef, botId: string): Promise<DirectAssignFacts> {
  const personSelect = { assigneeId: true, reporter: { select: { agentTokens: BOT_MARK } } } as const;
  const [row, history, plan] = await Promise.all([
    ref.kind === "subtask"
      ? tx.subtask.findUnique({ where: { id: ref.id }, select: personSelect }).then((r) => r && { ...r, typeName: null })
      : tx.workItem
          .findUnique({ where: { id: ref.id }, select: { ...personSelect, workItemType: { select: { name: true } } } })
          .then((r) => r && { ...r, typeName: r.workItemType?.name ?? null }),
    loadAssignmentHistory(tx, ref),
    planHoldOf(tx, ref),
  ]);
  if (!row) throw new AgentApiError(404, "Task không tồn tại hoặc bạn không có quyền xem");
  const reporter = row.reporter ? { isBot: row.reporter.agentTokens.length > 0 } : null;
  const assigner: Assigner = assignerOf(history.rows, botId, history.devBotIds, reporter);
  return {
    isAssignee: row.assigneeId === botId,
    isEpic: row.typeName === EPIC_TYPE_NAME,
    plan,
    assigner,
  };
}

/**
 * Subtask giao cho bot đi theo dây chuyền của US: bắt đầu code (`ai:dang-code`) → subtask TO DO sang Đang làm; test đạt (`ai:xong`)
 * → subtask chưa xong sang Xong (lịch đội / KPI tính việc của bot như người) + lịch sử subtask_activity "status". `scope` = US giao cho
 * người khác, bot chỉ có subtask. Bỏ qua subtask đang chạy dây chuyền riêng (aiState có giá trị — subtask giao thẳng cho bot).
 */
async function syncBotSubtasks(tx: Prisma.TransactionClient, workItemId: string, botId: string, to: AiState) {
  const [parent, mine] = await Promise.all([
    tx.workItem.findUnique({ where: { id: workItemId }, select: { assigneeId: true } }),
    tx.subtask.findMany({ where: { workItemId, assigneeId: botId }, select: { id: true, status: true, aiState: true } }),
  ]);
  const scope = mine.length > 0 && parent?.assigneeId !== botId;
  const sync = checklistSync(mine, to);
  if (!sync) return { scope, changed: 0 };
  await tx.subtask.updateMany({
    where: { id: { in: sync.subtasks.map((s) => s.id) } },
    data: sync.next === "DONE" ? { status: "DONE", progress: 100, timeRemaining: 0 } : { status: "IN_PROGRESS" },
  });
  for (const s of sync.subtasks) {
    await logSubtaskChanges(tx, s.id, botId, { assigneeId: botId, status: s.status }, { status: sync.next });
  }
  return { scope, changed: sync.subtasks.length };
}

/** % tối đa bot tự ghi cho subtask: 100% (Xong) chỉ đến khi người test đạt (ai:xong, syncBotSubtasks). */
export const BOT_SUBTASK_PERCENT_MAX = 90;

/**
 * Subtask `subCode` (KEY-13) của task `code` mà bot được ghi tiến độ: giao cho bot, hoặc chưa giao ai mà việc cha giao cho bot.
 * Subtask của người khác → 403 (bot không ghi đè việc của người).
 */
export async function resolveBotSubtask(session: AuthzSession, code: string, subCode: string) {
  const parentId = await resolveTaskId(session, code);
  const parsed = parseTaskCode(subCode);
  if (!parsed) throw new AgentApiError(400, `Mã subtask "${subCode}" không hợp lệ (dạng KEY-13)`);
  const [parent, sub] = await Promise.all([
    db.workItem.findUnique({ where: { id: parentId }, select: { assigneeId: true } }),
    db.subtask.findFirst({ where: { workItemId: parentId, taskNumber: parsed.number }, select: { id: true, status: true, assigneeId: true } }),
  ]);
  if (!sub) throw new AgentApiError(404, `Task ${code} không có subtask ${subCode}`);
  const own = sub.assigneeId === session.user.id || (!sub.assigneeId && parent?.assigneeId === session.user.id);
  if (!own) throw new AgentApiError(403, `Subtask ${subCode} giao cho người khác — bot chỉ ghi tiến độ subtask của mình`);
  if (sub.status === "DONE") throw new AgentApiError(409, `Subtask ${subCode} đã Xong`);
  return sub;
}

async function checklistDone(tx: Prisma.TransactionClient, workItemId: string): Promise<boolean> {
  const row = await tx.workItem.findUnique({ where: { id: workItemId }, select: { status: true, subtasks: { select: { status: true, progress: true } } } });
  return !!row && checklistCompletesParent(row.status, row.subtasks);
}

const asRef = (refOrId: TaskRef | string): TaskRef => (typeof refOrId === "string" ? { kind: "workItem", id: refOrId, spaceId: null } : refOrId);

/**
 * Việc đang TO DO → IN PROGRESS + 1 dòng lịch sử "status" (như người kéo thẻ; subtask → subtask_activity). Đã IN PROGRESS / DONE thì
 * giữ nguyên. Nhận id work item (cũ) hoặc TaskRef.
 */
export async function markInProgress(tx: Prisma.TransactionClient, refOrId: TaskRef | string, userId: string): Promise<"IN_PROGRESS" | "unchanged"> {
  const ref = asRef(refOrId);
  const where = { id: ref.id, status: "TODO" } as const;
  const data = { status: "IN_PROGRESS" } as const;
  const { count } = ref.kind === "subtask" ? await tx.subtask.updateMany({ where, data }) : await tx.workItem.updateMany({ where, data });
  if (count === 0) return "unchanged";
  await logActivity(tx, ref, userId, "status", "TODO", "IN_PROGRESS");
  return "IN_PROGRESS";
}

/**
 * Xong (`ai:xong`) → trạng thái việc = DONE + ghi lịch sử "status → DONE" (báo cáo tuần / sprint đọc từ đó), như người kéo thẻ.
 * Work item có Bug liên kết chưa RESOLVED → KHÔNG tự DONE (Bug cần nguyên nhân / cách xử lý — lib/bug-rules), để người đóng.
 * Subtask → DONE, 100%, còn lại 0 giờ, lịch sử subtask_activity.
 */
async function markDone(tx: Prisma.TransactionClient, ref: TaskRef, userId: string): Promise<"DONE" | "unchanged" | "bug-open"> {
  if (ref.kind === "subtask") {
    const sub = await tx.subtask.findUnique({ where: { id: ref.id }, select: { status: true } });
    if (!sub || sub.status === "DONE") return "unchanged";
    await tx.subtask.update({ where: { id: ref.id }, data: { status: "DONE", progress: 100, timeRemaining: 0 } });
    await logActivity(tx, ref, userId, "status", sub.status, "DONE");
    return "DONE";
  }
  const row = await tx.workItem.findUnique({ where: { id: ref.id }, select: { status: true, linkedBug: { select: { status: true } } } });
  if (!row || isClosedStatus(row.status)) return "unchanged";
  if (row.linkedBug && row.linkedBug.status !== "RESOLVED") return "bug-open";
  await tx.workItem.update({ where: { id: ref.id }, data: { status: "DONE" } });
  await logActivity(tx, ref, userId, "status", row.status, "DONE");
  return "DONE";
}

/**
 * Gửi tin nhắn riêng (chat DM) cho 1 người VỀ 1 task — vd hỏi người tạo US khi chưa rõ. Người nhận phải là người thật (không phải
 * bot), còn hoạt động và xem được task đó (thành viên space + security level), nên bot không nhắn được cho người ngoài việc.
 * Tin luôn kèm mã + link task (buildTaskMessage). Dùng lại createDM / sendMessage của chat (cùng kiểm quyền, realtime, chưa đọc).
 * Mã subtask: tin ghi mã + tiêu đề subtask, link trang việc cha; người nhận phải xem được việc cha.
 */
export async function sendTaskMessage(session: AuthzSession, code: string, toUsername: string, text: string) {
  const row = await messageTaskOf(await resolveTaskRef(session, code));
  if (!row?.spaceId) throw new AgentApiError(400, "Task không thuộc space nào");
  const target = await db.user.findFirst({
    where: { username: toUsername.trim(), locked: false, agentTokens: { none: {} } },
    select: { id: true, name: true, username: true },
  });
  const canSee = target && target.id !== session.user.id
    && (await userHasPermission(target.id, row.spaceId, "read")) && (await canUserSeeWorkItem(row.pageId, target.id));
  if (!target || !canSee) throw new AgentApiError(404, `Không nhắn được cho "${toUsername}" — không có người này hoặc họ không xem được task ${code}`);

  let content: string;
  try {
    content = buildTaskMessage(text, { code: taskCode(row) ?? code, title: row.title, url: taskUrl(process.env.NEXTAUTH_URL, row.spaceId, row.pageId) });
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Tin nhắn không hợp lệ");
  }
  const channel = await createDM(target.id);
  const message = await sendMessage({ channelId: channel.id, content });
  return { to: { name: target.name, username: target.username }, channelId: channel.id, messageId: message.id, createdAt: message.createdAt.toISOString() };
}

/** Việc ghi trong tin nhắn: mã + tiêu đề của chính việc (task / subtask); `pageId` = việc có trang (subtask → việc cha). */
async function messageTaskOf(ref: TaskRef) {
  if (ref.kind === "workItem") {
    const row = await db.workItem.findUnique({ where: { id: ref.id }, select: { id: true, title: true, spaceId: true, taskNumber: true, space: { select: { key: true } } } });
    return row && { ...row, pageId: row.id };
  }
  const sub = await db.subtask.findUnique({
    where: { id: ref.id },
    select: { title: true, taskNumber: true, workItem: { select: { id: true, spaceId: true, space: { select: { key: true } } } } },
  });
  return sub && { title: sub.title, taskNumber: sub.taskNumber, spaceId: sub.workItem.spaceId, space: sub.workItem.space, pageId: sub.workItem.id };
}
