import "server-only";
import { agentReadyWhere } from "@/lib/agent/agent-start-model";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { htmlToText } from "@/lib/agent/markdown";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import type { AgentRole } from "@/lib/agent/pending";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { directRoleOf, directTaskRole, type DirectComment } from "@/lib/agent/direct-work-model";
import { directSubtaskRole, subtaskCode, type SubtaskCandidate } from "@/lib/agent/subtask-read-model";
import { assignedByOfRef } from "@/lib/agent/assignment-history";
import { directWorkHoldReason, directWorkNotHeldWhere, toPlanItemState } from "@/lib/projects/plan-item";
import { OPEN_STATUS } from "@/lib/work-item-status";

// Việc giao thẳng cho bot PO / Review / UI/UX / Tester / Research (luật thuần: direct-work-model.ts). Đọc DB cho /pending và GET
// /tasks/KEY-12. Agent Dev không đi luồng này (directRoleOf("dev") = null). Việc PO đề xuất chưa duyệt / cần sửa / đã bỏ (hoặc nằm trong
// Epic như vậy) còn TO DO thì bị giữ như ở đường Agent Dev: không liệt kê, cờ `direct` false (directWorkHoldReason — plan-item.ts).

const PLAN_HOLD_SELECT = { status: true, planState: true, parent: { select: { planState: true } } } as const;

type PlanHoldRow = { status: string; planState: string | null; parent: { planState: string | null } | null };

/** Lý do việc giao thẳng bị plan giữ (null = làm được). `subtaskStatus` = trạng thái subtask khi `row` là việc cha của subtask. */
export function directHoldOf(row: PlanHoldRow, subtaskStatus?: string): string | null {
  return directWorkHoldReason({
    planState: toPlanItemState(row.planState),
    parentPlanState: toPlanItemState(row.parent?.planState),
    status: row.status,
    ...(subtaskStatus !== undefined && { subtaskStatus }),
  });
}

/** Đọc việc `workItemId` rồi áp directHoldOf — cho đường "bắt tay làm" (task-write.ts) và cờ `direct`. Không thấy việc → null. */
export async function directHoldReasonFor(workItemId: string, subtaskStatus?: string): Promise<string | null> {
  const row = await db.workItem.findUnique({ where: { id: workItemId }, select: PLAN_HOLD_SELECT });
  return row ? directHoldOf(row, subtaskStatus) : null;
}

/** Trần số task giao thẳng đọc mỗi lần /pending (bot thường có vài việc). */
const DIRECT_TASK_LIMIT = 50;
/** Đủ để thấy bình luận kết quả mới nhất của bot và bình luận người sau nó. */
const DIRECT_COMMENT_LIMIT = 20;

const BOT_MARK = { select: { id: true }, take: 1 } as const;

const DIRECT_COMMENT_SELECT = {
  orderBy: { createdAt: "desc" },
  take: DIRECT_COMMENT_LIMIT,
  select: { content: true, authorId: true, author: { select: { agentTokens: BOT_MARK } } },
} satisfies Prisma.WorkItem$commentsArgs;

type DirectCommentRow = { content: string; authorId: string; author: { agentTokens: { id: string }[] } };

function toDirectComments(rows: readonly DirectCommentRow[], botId: string): DirectComment[] {
  return rows.map((c) => ({ bySelf: c.authorId === botId, isBot: c.author.agentTokens.length > 0, text: htmlToText(c.content) }));
}

/** Vai giao thẳng của bot theo hồ sơ vai báo gần nhất (agent_role_profile). null = Dev / chưa báo hồ sơ. */
export async function botDirectRole(botId: string): Promise<AgentRole | null> {
  const profile = await db.agentRoleProfile.findFirst({ where: { userId: botId }, orderBy: { reportedAt: "desc" }, select: { role: true } });
  return directRoleOf(profile?.role);
}

/**
 * Việc giao thẳng đang chờ bot gọi làm (cho /pending): task bot xem được, giao cho chính bot, chưa có nhãn ai:*, chưa xong, không
 * phải Epic, không bị plan giữ, chưa trả lời (hoặc người vừa bình luận sau lượt trả lời cuối) — cộng subtask giao thẳng
 * (listDirectSubtasks). Bot không đi luồng này → [] (không truy vấn task).
 */
export async function listDirectWork(session: AuthzSession): Promise<{ code: string | null; role: AgentRole }[]> {
  const botId = session.user.id;
  const role = await botDirectRole(botId);
  if (!role) return [];
  const [items, subtasks] = await Promise.all([listDirectItems(session, botId, role), listDirectSubtasks(session, botId, role)]);
  return [...items, ...subtasks];
}

async function listDirectItems(session: AuthzSession, botId: string, role: AgentRole): Promise<{ code: string | null; role: AgentRole }[]> {
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        readableWorkItemWhere(session),
        { assigneeId: botId, status: OPEN_STATUS },
        { labels: { none: { name: { startsWith: AI_LABEL_PREFIX } } } },
        // Lọc ngay ở DB (việc bị giữ không chiếm chỗ trong trần DIRECT_TASK_LIMIT); luật thuần kiểm lại bên dưới.
        directWorkNotHeldWhere(),
        // Hẹn "Agent bắt đầu từ" ở tương lai → chưa làm (lib/agent/agent-start-model.ts).
        agentReadyWhere(new Date()),
      ],
    },
    take: DIRECT_TASK_LIMIT,
    orderBy: { updatedAt: "desc" },
    select: {
      taskNumber: true,
      space: { select: { key: true } },
      workItemType: { select: { name: true } },
      comments: DIRECT_COMMENT_SELECT,
      ...PLAN_HOLD_SELECT,
    },
  });
  return rows.flatMap((row) => {
    if (directHoldOf(row) !== null) return [];
    const hit = directTaskRole({
      role,
      isAssignee: true,
      isEpic: row.workItemType?.name === EPIC_TYPE_NAME,
      hasAiLabel: false,
      isDone: false,
      comments: toDirectComments(row.comments, botId),
    });
    const code = row.space && row.taskNumber != null ? `${row.space.key}-${row.taskNumber}` : null;
    return hit ? [{ code, role: hit }] : [];
  });
}

/**
 * Subtask giao thẳng chờ bot làm (Luật nhận — subtask-read-model.ts): subtask giao cho bot, chưa có trạng thái AI, chưa xong, việc cha
 * bot xem được và KHÔNG giao cho chính bot (cha giao bot → subtask là checklist của US). Bình luận đọc theo subtask. Việc cha bị plan giữ
 * (cả cha lẫn subtask còn TO DO) → subtask cũng bị giữ.
 */
async function listDirectSubtasks(session: AuthzSession, botId: string, role: AgentRole): Promise<{ code: string | null; role: AgentRole }[]> {
  const rows = await db.subtask.findMany({
    where: {
      AND: [
        { assigneeId: botId, status: OPEN_STATUS, aiState: null },
        { workItem: readableWorkItemWhere(session) },
        // Subtask theo giờ hẹn "Agent bắt đầu từ" của việc cha.
        { workItem: agentReadyWhere(new Date()) },
        // NULL viết riêng — `not` bỏ dòng NULL.
        { workItem: { OR: [{ assigneeId: null }, { assigneeId: { not: botId } }] } },
        { OR: [{ status: { not: "TODO" } }, { workItem: directWorkNotHeldWhere() }] },
      ],
    },
    take: DIRECT_TASK_LIMIT,
    orderBy: { updatedAt: "desc" },
    select: {
      taskNumber: true,
      status: true,
      aiState: true,
      assigneeId: true,
      workItem: { select: { assigneeId: true, space: { select: { key: true } }, ...PLAN_HOLD_SELECT } },
      comments: DIRECT_COMMENT_SELECT,
    },
  });
  return rows.flatMap((row) => {
    if (directHoldOf(row.workItem, row.status) !== null) return [];
    const candidate: SubtaskCandidate = { assigneeId: row.assigneeId, status: row.status, aiState: row.aiState, parentAssigneeId: row.workItem.assigneeId };
    const hit = directSubtaskRole(candidate, botId, role, toDirectComments(row.comments, botId));
    return hit ? [{ code: subtaskCode(row.workItem.space?.key, row.taskNumber), role: hit }] : [];
  });
}

/** Task (đã kiểm xem được) có đang là việc giao thẳng chờ bot gọi làm không — cờ `direct` ở GET /tasks/KEY-12. */
export async function isDirectWorkFor(
  botId: string,
  row: { id: string; status: string; assigneeId: string | null; typeName: string | null; labels: readonly string[] },
): Promise<boolean> {
  if (row.assigneeId !== botId) return false;
  const role = await botDirectRole(botId);
  if (!role) return false;
  if ((await directHoldReasonFor(row.id)) !== null) return false;
  const comments = await db.comment.findMany({
    where: { workItemId: row.id },
    orderBy: { createdAt: "desc" },
    take: DIRECT_COMMENT_LIMIT,
    select: DIRECT_COMMENT_SELECT.select,
  });
  return (
    directTaskRole({
      role,
      isAssignee: true,
      isEpic: row.typeName === EPIC_TYPE_NAME,
      hasAiLabel: row.labels.some((n) => n.startsWith(AI_LABEL_PREFIX)),
      isDone: row.status === "DONE",
      comments: toDirectComments(comments, botId),
    }) !== null
  );
}

/** Subtask (đã kiểm xem được) có đang là việc giao thẳng chờ bot gọi làm không — cờ `direct` ở GET /tasks/<mã subtask>. */
export async function isDirectSubtaskFor(botId: string, row: SubtaskCandidate & { id: string; workItemId: string }): Promise<boolean> {
  if (row.assigneeId !== botId) return false;
  const role = await botDirectRole(botId);
  if (!role) return false;
  if ((await directHoldReasonFor(row.workItemId, row.status)) !== null) return false;
  const comments = await db.comment.findMany({
    where: { subtaskId: row.id },
    orderBy: { createdAt: "desc" },
    take: DIRECT_COMMENT_LIMIT,
    select: DIRECT_COMMENT_SELECT.select,
  });
  return directSubtaskRole(row, botId, role, toDirectComments(comments, botId)) !== null;
}

/**
 * `assignedBy` ở GET /tasks/KEY-12: người THẬT gần nhất đặt người làm thành người làm hiện tại (task_activity field "assigneeId",
 * ghi bởi updateWorkItem / createWorkItem). Bot đặt → bỏ qua; bot Dev nhận thay → lần theo người đã giao cho bot Dev trước
 * (lib/agent/assignment-history.ts). Không có → null (bộ chạy giao lại người tạo).
 */
export async function assignedByOf(workItemId: string, assigneeId: string | null): Promise<{ username: string; name: string } | null> {
  return assignedByOfRef({ kind: "workItem", id: workItemId }, assigneeId);
}

/**
 * `assignedBy` ở GET /tasks/<mã subtask>: như assignedByOf nhưng đọc lịch sử subtask (subtask_activity field "assigneeId", ghi bởi
 * createSubItem / updateSubItem …). Không đụng lịch sử việc cha.
 */
export async function subtaskAssignedByOf(subtaskId: string, assigneeId: string | null): Promise<{ username: string; name: string } | null> {
  return assignedByOfRef({ kind: "subtask", id: subtaskId }, assigneeId);
}
