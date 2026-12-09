import "server-only";
import { agentReadyWhere } from "@/lib/agent/agent-start-model";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addComment } from "@/actions/comments";
import { readableSpaceWhere, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { markdownToHtml } from "@/lib/agent/markdown";
import { DONE_COMMENT_DAYS, DONE_READ_STATES, PENDING_COMMENT_SCAN, pendingComments, roleNeededFor, type AgentRole } from "@/lib/agent/pending";
import { toPlanStatus } from "@/lib/projects/plan";
import { planNeedsAgentWork } from "@/lib/projects/plan-item";
import { AI_LABEL_PREFIX, currentAiState } from "@/lib/agent/pipeline";
import { parseQuestionPayload, questionsToMarkdown, readStoredPayload } from "@/lib/agent/question-format";
import { listUnstartedTasks, mineWhere, taskCode } from "@/lib/agent/tasks";
import { countDiscoveryWork } from "@/lib/agent/discovery";
import { countFeedbackWork } from "@/lib/agent/feedback";
import { listDirectWork } from "@/lib/agent/direct-work";
import { countSummaryWork } from "@/lib/agent/summary-queue";
import { resolveTaskRef } from "@/lib/agent/task-ref";
import { commentScope } from "@/lib/agent/task-ref-model";
import { pendingSubtaskWork } from "@/lib/agent/subtask-read";
import { RUN_CHECKS_SELECT, pickRunChecks } from "@/lib/agent/run-checks-model";
import { configuredStepsOfItem, loadWorkflows } from "@/lib/agent/workflow";
import { agentStepRole, pendingAllowed, pendingForBot, pendingRole } from "@/lib/agent/workflow-flow-model";
import { WORKFLOW_CHOICE_SELECT, pickWorkflowChoice } from "@/lib/agent/workflow-choice-model";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Bot đăng bộ câu hỏi CÓ LỰA CHỌN (người bấm chọn trên trang task — components/agent-question-card) + "có việc cho AI không?"
// (máy chạy agent hỏi vài phút 1 lần, chỉ gọi Claude khi có việc). Người trả lời: actions/agent-questions.ts.

/**
 * POST /tasks/KEY-12/questions — đăng 1 bình luận chứa bộ câu hỏi (Markdown đọc được ở mọi nơi + @nhắc người) và lưu dữ liệu
 * câu hỏi để trang task hiện nút chọn. `mention` = username (người xem được task) → @Tên đầy đủ để họ nhận thông báo. Mã subtask →
 * bình luận gắn subtask (người trả lời trên panel subtask — actions/agent-questions.ts kiểm quyền theo việc cha).
 */
export async function postTaskQuestions(session: AuthzSession, code: string, body: Record<string, unknown>) {
  const ref = await resolveTaskRef(session, code);
  let payload;
  try {
    payload = parseQuestionPayload({ intro: body.intro, questions: body.questions });
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "Dữ liệu câu hỏi không hợp lệ");
  }
  const usernames = Array.isArray(body.mention) ? body.mention.filter((u): u is string => typeof u === "string").slice(0, 3) : [];
  const people = usernames.length
    ? await db.user.findMany({ where: { username: { in: usernames }, locked: false, agentTokens: { none: {} } }, select: { name: true } })
    : [];
  const heading = typeof body.heading === "string" && body.heading.trim() ? body.heading.trim().slice(0, 120) : `🤖 PM-AI · HỎI NGƯỜI LIÊN QUAN · ${code}`;
  const markdown = questionsToMarkdown(payload, people.map((p) => p.name), heading);

  const comment = await addComment({ content: markdownToHtml(markdown), ...commentScope(ref) });
  const question = await db.agentQuestion.create({
    data: { commentId: comment.id, payload: payload as unknown as Prisma.InputJsonValue },
    select: { id: true },
  });
  return { commentId: comment.id, questionId: question.id, questions: payload.items.map((q) => ({ id: q.id, options: q.options.map((o) => o.key) })) };
}

/** Câu hỏi + câu trả lời đã lưu của các bình luận (cho GET /tasks/KEY-12). */
export async function questionsByComment(commentIds: string[]) {
  if (commentIds.length === 0) return new Map<string, unknown>();
  const rows = await db.agentQuestion.findMany({
    where: { commentId: { in: commentIds } },
    select: { id: true, commentId: true, payload: true, answers: true, answeredAt: true, answeredBy: { select: { name: true, username: true } } },
  });
  return new Map(
    rows.map((r) => [
      r.commentId,
      {
        id: r.id,
        items: readStoredPayload(r.payload)?.items ?? [],
        answers: r.answers ?? null,
        answeredBy: r.answeredBy?.name ?? null,
        answeredByUsername: r.answeredBy?.username ?? null,
        answeredAt: r.answeredAt?.toISOString() ?? null,
      },
    ]),
  );
}

/** Trần số dự án đọc khi đếm `plan` (bot lên plan vài dự án — dư nhiều). */
const PLAN_PROJECT_LIMIT = 200;

/** Việc PO đề xuất người vừa "Góp ý" (can-sua): Epic, hoặc US / Task con của Epic. */
const NEEDS_CHANGES = "can-sua";

/**
 * Số dự án chọn bot đang gọi ở ô "Agent lên plan" (plannerId), đã có chỉ tiêu hoặc File plan, mà Agent PO cần làm tiếp (planNeedsAgentWork):
 * plan chưa lên (planStatus null) / người nhờ đề xuất thêm, sửa (can-sua), CỘNG dự án có ≥ 1 việc PO đề xuất đang "Cần sửa". Chỉ dự án
 * trong space bot đọc được (readableSpaceWhere — như người thật).
 */
async function countPlanWork(session: AuthzSession): Promise<number> {
  const projects = await db.spaceProject.findMany({
    where: { AND: [readableSpaceWhere(session), { plannerId: session.user.id, OR: [{ targets: { some: {} } }, { planFile: { isNot: null } }] }] },
    take: PLAN_PROJECT_LIMIT,
    select: {
      planStatus: true,
      epics: {
        where: { workItem: { OR: [{ planState: NEEDS_CHANGES }, { children: { some: { planState: NEEDS_CHANGES } } }] } },
        select: { workItemId: true },
        take: 1,
      },
    },
  });
  return projects.filter((p) => planNeedsAgentWork(toPlanStatus(p.planStatus), p.epics.length)).length;
}

const DONE_READ_LIMIT = 100;
const doneCommentSince = (now = Date.now()) => new Date(now - DONE_COMMENT_DAYS * 86_400_000);

const PENDING_ROW_SELECT = {
  ...RUN_CHECKS_SELECT,
  ...WORKFLOW_CHOICE_SELECT,
  taskNumber: true,
  aiStep: true,
  status: true,
  space: { select: { key: true } },
  workItemType: { select: { name: true } },
  labels: { select: { name: true } },
  comments: {
    orderBy: { createdAt: "desc" },
    take: PENDING_COMMENT_SCAN,
    select: { content: true, createdAt: true, author: { select: { agentTokens: { select: { id: true }, take: 1 } } } },
  },
  // Lúc việc vào trạng thái AI hiện tại (bình luận viết trước / cùng lúc đổi bước không phải bình luận mới — roleNeededFor).
  activities: { where: { field: "aiState" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
} satisfies Prisma.WorkItemSelect;

/**
 * GET /pending — task nào đang cần PM / DEV / agent kiểm (Review Code, UI/UX, Tester) / Research làm tiếp (roleNeeded theo trạng thái +
 * bình luận mới nhất — gồm câu hỏi giữa các agent theo mũi tên người nhận "→ UIUX-AI"), cộng việc mới được giao cho `assignee` chưa
 * vào dây chuyền (`unstarted` — vẫn cộng vào `pm` như bản cũ; Agent Dev đọc
 * `unstarted` để nhận thẳng US người giao — luồng 2), cộng `plan` (dự án chọn bot lên plan, đã có chỉ tiêu, cần lên / sửa plan), cộng
 * `discovery` / `adopt` (mục Discovery cần PO chấm / mục "Làm ngay" chờ PO đưa vào dự án — chỉ token canPlan). Chỉ đọc, rẻ: máy chạy agent
 * hỏi vài phút 1 lần. Giữ nguyên mọi trường cũ — bot Trợ lý / bot đang chạy đọc pm, dev, unstarted, tasks. Cộng việc người giao thẳng
 * cho chính bot gọi khi bot là PO / Review / UI/UX / Tester / Research (vai theo hồ sơ vai — direct-work.ts): đếm vào vai đó, ghi ở
 * tasks[] với `state: null, direct: true`. Subtask giao bot (Luật nhận — subtask-read.ts) tính như task ở cả 3 nhóm: dây chuyền (cột
 * aiState), `unstarted`, giao thẳng; `code` là mã subtask.
 * Bot đọc mọi bình luận người (roleNeededFor): Chờ duyệt code / Xong có bình luận người mới → `pm`; việc đã DONE (người đóng / dây chuyền
 * xong) có bình luận người trong 7 ngày → `pm` đọc (chỉ ai:xong / ai:can-nguoi / ai:cho-duyet-code).
 */
export async function pendingWork(
  session: AuthzSession,
  opts: { assignee?: string; currentSprint?: boolean; mine?: string[] | null; canPlan?: boolean; summary?: boolean },
) {
  const scope: Prisma.WorkItemWhereInput[] = [
    readableWorkItemWhere(session),
    // Nhiều bot cùng 1 space: chỉ task giao cho bot này / chủ bot. Không gửi mine → như cũ (mọi task bot xem được).
    ...(opts.mine ? [mineWhere(opts.mine)] : []),
    // Người hẹn "Agent bắt đầu từ" ở tương lai → chưa bot nào thấy việc (lib/agent/agent-start-model.ts).
    agentReadyWhere(new Date()),
  ];
  const [active, done] = await Promise.all([
    db.workItem.findMany({
      where: {
        AND: [
          ...scope,
          { labels: { some: { name: { startsWith: AI_LABEL_PREFIX } } } },
          // Việc người đã chuyển Done (nhãn còn sót) → agent không nhận lại (trừ PO đọc bình luận mới — nhóm `done` dưới).
          { status: OPEN_STATUS },
        ],
      },
      take: 200,
      orderBy: { updatedAt: "desc" },
      select: PENDING_ROW_SELECT,
    }),
    // Việc đã DONE (dây chuyền xong / người đóng tay) mà người vừa bình luận → Agent PO đọc (làm tiếp / trả lời) — roleNeededFor.
    db.workItem.findMany({
      where: {
        AND: [
          ...scope,
          { labels: { some: { name: { in: [...DONE_READ_STATES] } } } },
          { status: "DONE" },
          { comments: { some: { createdAt: { gte: doneCommentSince() }, author: { agentTokens: { none: {} } } } } },
        ],
      },
      take: DONE_READ_LIMIT,
      orderBy: { updatedAt: "desc" },
      select: PENDING_ROW_SELECT,
    }),
  ]);
  /** `direct: true` = việc giao thẳng (chưa vào dây chuyền, `state` null) — direct-work.ts. Bộ chạy cũ bỏ qua dòng state null. */
  const tasks: { code: string | null; state: string | null; role: AgentRole; direct?: true }[] = [];
  const workflows = await loadWorkflows();
  for (const row of [...active, ...done]) {
    const state = currentAiState(row.labels.map((l) => l.name));
    if (!state) continue;
    // Quy trình áp cho việc (đã chọn, không thì mặc định của loại): vai của bước đang tắt với việc này không thấy việc; bước giao riêng
    // 1 bot ("Ai làm") → chỉ bot đó thấy; ai:cho-buoc-agent → vai theo kiểu agent của bước con trỏ (lib/agent/workflow-flow-model.ts).
    const steps = configuredStepsOfItem(workflows, row.workItemType?.name ?? null, false, pickWorkflowChoice(row));
    const needed = roleNeededFor(state, pendingComments(row.comments), {
      stepRole: agentStepRole(steps, row.aiStep),
      enteredAt: row.activities[0]?.createdAt ?? null,
      statusDone: row.status === "DONE",
    });
    const role = pendingRole(steps, pickRunChecks(row), state, needed, row.aiStep);
    if (role && pendingAllowed(steps, pickRunChecks(row), state, role, row.aiStep) && pendingForBot(steps, state, row.aiStep, session.user.id)) {
      tasks.push({ code: taskCode(row), state, role });
    }
  }
  const [unstartedTasks, plan, discoveryWork, feedback, direct, subtaskWork, summaries] = await Promise.all([
    opts.assignee ? listUnstartedTasks(session, { assignee: opts.assignee, limit: 20, currentSprint: opts.currentSprint }) : [],
    // Chỉ bot lên plan được (token canPlan) mới đếm — bot khác bị chọn lên plan thì không gọi /plan được, đếm vào chỉ làm long-poll quay vòng.
    opts.canPlan ? countPlanWork(session) : 0,
    // Discovery (chấm điểm / đưa mục Làm ngay vào dự án): cũng chỉ token canPlan.
    countDiscoveryWork(session, opts.canPlan === true),
    // Bảng Feedback (chấm + viết spec): chỉ token canPlan của bot làm cho bảng (bot canPlan có username nhỏ nhất).
    countFeedbackWork(session, opts.canPlan === true),
    // Việc người giao thẳng cho bot PO / Review / UI/UX / Tester / Research (theo hồ sơ vai của bot gọi; bot Dev → []).
    listDirectWork(session),
    // Subtask giao bot đang trong dây chuyền (cột aiState, Luật nhận — subtask-read.ts): cùng luật roleNeeded như task.
    pendingSubtaskWork(session, opts.mine),
    // "Tổng kết việc" (Agent PO): chỉ khi bộ chạy xin (summary=1) + token canPlan — bot khác / bộ chạy cũ: 0, không tốn truy vấn.
    opts.summary ? countSummaryWork(session, opts.canPlan === true) : { summary: 0, summaryBackfill: 0 },
  ]);
  tasks.push(...subtaskWork);
  for (const d of direct) tasks.push({ code: d.code, state: null, role: d.role, direct: true });
  const unstarted = unstartedTasks.length;
  const count = (role: AgentRole) => tasks.filter((t) => t.role === role).length;
  return {
    pm: count("pm") + unstarted,
    dev: count("dev"),
    review: count("review"),
    uiux: count("uiux"),
    tester: count("tester"),
    // Agent Research: task đang chờ trả lời mà câu hỏi mới nhất chỉ tới "→ RESEARCH-AI" (roleNeeded / addressedRole), cộng việc giao
    // thẳng cho bot Research. pm / review / uiux / tester cũng cộng việc giao thẳng của bot vai đó (tasks[].direct).
    research: count("research"),
    plan,
    discovery: discoveryWork.discovery,
    adopt: discoveryWork.adopt,
    feedback,
    // Agent PO: việc Xong ≤ 14 ngày chờ tổng kết (đánh thức long-poll) + việc cũ hơn (không đánh thức — bộ chạy làm khi rảnh).
    summary: summaries.summary,
    summaryBackfill: summaries.summaryBackfill,
    unstarted,
    tasks,
    /** Server bỏ qua bình luận "🤖 AI · ĐÃ NHẬN" khi tính việc → máy được trả lời "đã nhận" bằng BÌNH LUẬN trên task. */
    ackAware: true,
    /** Server hiểu ?sprint=current và nhãn ai:xong (xong → DONE). */
    sprintAware: true,
  };
}
