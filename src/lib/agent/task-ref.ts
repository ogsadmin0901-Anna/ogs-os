import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { assertSubtaskAccess, assertWorkItemAccess, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { AgentApiError } from "@/lib/agent/api";
import { botScopeWhere } from "@/lib/agent/asker";
import { AI_LABEL_PREFIX, AI_STATE_META, currentAiState, isAiState, parseTaskCode, type AiState } from "@/lib/agent/pipeline";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { userTaskParts, type UserTaskParts } from "@/lib/work-item-task-code";

// Đọc / ghi "việc tham chiếu" (work_item | subtask) cho API agent: tìm theo mã, trạng thái AI (nhãn ai:* với work_item, cột aiState
// với subtask), lịch sử (task_activity | subtask_activity), khoá dòng, quyền sửa. Luật thuần ở task-ref-model.ts.

export type { TaskRef } from "@/lib/agent/task-ref-model";

type Tx = Prisma.TransactionClient;

/** Cùng câu lỗi với resolveTaskId — không lộ việc có tồn tại hay không. */
const NOT_FOUND = "Task không tồn tại hoặc bạn không có quyền xem";

/**
 * Việc theo mã "KEY-12": work_item trước, không có thì subtask cùng space (dãy số chung với work_item). Quyền đọc subtask = quyền đọc
 * việc cha. `scopeUserId` (trả lời thay người hỏi): bot cũng phải xem được việc (cha). Không có / không xem được → 404 cùng 1 câu.
 */
export async function resolveTaskRef(session: AuthzSession, code: string, scopeUserId?: string): Promise<TaskRef> {
  const parsed = parseTaskCode(code);
  if (!parsed) throw new AgentApiError(400, `Mã task "${code}" không hợp lệ (dạng KEY-12)`);
  const scope: Prisma.WorkItemWhereInput[] = scopeUserId ? [botScopeWhere(scopeUserId)] : [];
  const item = await db.workItem.findFirst({
    where: { AND: [{ taskNumber: parsed.number, space: { key: parsed.key } }, readableWorkItemWhere(session), ...scope] },
    select: { id: true, spaceId: true },
  });
  if (item) return { kind: "workItem", id: item.id, spaceId: item.spaceId };
  const sub = await db.subtask.findFirst({
    where: {
      taskNumber: parsed.number,
      workItem: { AND: [{ space: { key: parsed.key } }, readableWorkItemWhere(session), ...scope] },
    },
    select: { id: true, workItemId: true, workItem: { select: { spaceId: true } } },
  });
  if (!sub) throw new AgentApiError(404, NOT_FOUND);
  return { kind: "subtask", id: sub.id, parentId: sub.workItemId, spaceId: sub.workItem.spaceId };
}

/** Trạng thái AI hiện tại: work_item = nhãn ai:* "tiến xa" nhất; subtask = cột aiState (giá trị lạ coi như chưa có). */
export async function readAiState(tx: Tx | typeof db, ref: TaskRef): Promise<AiState | null> {
  if (ref.kind === "subtask") {
    const row = await tx.subtask.findUnique({ where: { id: ref.id }, select: { aiState: true } });
    return row?.aiState && isAiState(row.aiState) ? row.aiState : null;
  }
  const labels = await tx.label.findMany({
    where: { name: { startsWith: AI_LABEL_PREFIX }, workItems: { some: { id: ref.id } } },
    select: { name: true },
  });
  return currentAiState(labels.map((l) => l.name));
}

/**
 * Ghi trạng thái AI `to`. work_item: thay mọi nhãn ai:* của việc bằng đúng 1 nhãn `to` (tạo nhãn trong space nếu chưa có);
 * subtask: ghi cột aiState. Không kiểm cạnh / quyền — người gọi (transitionTask) kiểm trước, trong transaction đã khoá dòng.
 */
export async function writeAiState(tx: Tx, ref: TaskRef, to: AiState): Promise<void> {
  if (ref.kind === "subtask") {
    await tx.subtask.update({ where: { id: ref.id }, data: { aiState: to } });
    return;
  }
  const spaceId = ref.spaceId;
  if (!spaceId) throw new AgentApiError(400, "Task không thuộc space nào");
  const labels = await tx.label.findMany({
    where: { spaceId, name: { startsWith: AI_LABEL_PREFIX }, workItems: { some: { id: ref.id } } },
    select: { id: true },
  });
  const target = await tx.label.upsert({
    where: { spaceId_name: { spaceId, name: to } },
    create: { spaceId, name: to, color: AI_STATE_META[to].color },
    update: {},
    select: { id: true },
  });
  await tx.workItem.update({
    where: { id: ref.id },
    data: { labels: { disconnect: labels.map((l) => ({ id: l.id })), connect: { id: target.id } } },
  });
}

/**
 * Khoá "KEY-12" (subtask: khoá của subtask — cùng dãy số với work item của space); không rõ → "Việc". CHỈ cho bot / API / log / nhánh
 * git — chữ người dùng đọc (thông báo, tin chat) dùng userTaskPartsOf (OGS-331).
 */
export async function taskCodeOf(ref: TaskRef): Promise<string> {
  if (ref.kind === "subtask") {
    const sub = await db.subtask.findUnique({ where: { id: ref.id }, select: { taskNumber: true, workItem: { select: { space: { select: { key: true } } } } } });
    const key = sub?.workItem.space?.key;
    return key && sub?.taskNumber != null ? `${key}-${sub.taskNumber}` : "Việc";
  }
  const row = await db.workItem.findUnique({ where: { id: ref.id }, select: { taskNumber: true, space: { select: { key: true } } } });
  return row?.space && row.taskNumber != null ? `${row.space.key}-${row.taskNumber}` : "Việc";
}

/** Mã + tên người dùng thấy (OGS-331): TASK-#### của việc; subtask → TASK của việc cha + tên subtask; không có mã → chỉ tên. null = không còn. */
export async function userTaskPartsOf(ref: TaskRef): Promise<UserTaskParts | null> {
  if (ref.kind === "subtask") {
    const sub = await db.subtask.findUnique({ where: { id: ref.id }, select: { title: true, workItem: { select: { taskCode: true, title: true } } } });
    return sub && userTaskParts(sub.workItem, sub);
  }
  const row = await db.workItem.findUnique({ where: { id: ref.id }, select: { taskCode: true, title: true } });
  return row && userTaskParts(row);
}

/** Con trỏ bước tự thêm (cột ai_step — lib/agent/workflow-flow-model.ts). Chỉ có nghĩa khi việc ở ai:cho-buoc-agent / ai:cho-nguoi. */
export async function readAiStep(tx: Tx | typeof db, ref: TaskRef): Promise<string | null> {
  const row =
    ref.kind === "subtask"
      ? await tx.subtask.findUnique({ where: { id: ref.id }, select: { aiStep: true } })
      : await tx.workItem.findUnique({ where: { id: ref.id }, select: { aiStep: true } });
  return row?.aiStep ?? null;
}

/** Field lịch sử việc khi đổi con trỏ bước tự thêm (sơ đồ đọc để tính thời gian ở bước — averageStepDurations). */
export const AI_STEP_FIELD = "aiStep";

/**
 * Ghi con trỏ bước tự thêm `next` nếu khác `prev` + 1 dòng lịch sử "aiStep" (ghi TRƯỚC dòng "aiState" của cùng lần đổi). Người gọi đã
 * khoá dòng.
 */
export async function writeAiStep(tx: Tx, ref: TaskRef, userId: string, prev: string | null, next: string | null): Promise<void> {
  if (prev === next) return;
  if (ref.kind === "subtask") await tx.subtask.update({ where: { id: ref.id }, data: { aiStep: next }, select: { id: true } });
  else await tx.workItem.update({ where: { id: ref.id }, data: { aiStep: next }, select: { id: true } });
  await logActivity(tx, ref, userId, AI_STEP_FIELD, prev, next);
}

/** 1 dòng lịch sử: work_item → task_activity, subtask → subtask_activity (không trộn vào lịch sử việc cha). */
export async function logActivity(
  tx: Tx,
  ref: TaskRef,
  userId: string,
  field: string,
  oldValue: string | null,
  newValue: string | null,
): Promise<void> {
  if (ref.kind === "subtask") {
    await tx.subtaskActivity.create({ data: { subtaskId: ref.id, userId, field, oldValue, newValue } });
    return;
  }
  await tx.taskActivity.create({ data: { workItemId: ref.id, userId, field, oldValue, newValue } });
}

/** Khoá dòng việc (SELECT … FOR UPDATE trên đúng bảng) — 2 bot không nhận / đổi trạng thái trùng. */
export async function lockRef(tx: Tx, ref: TaskRef): Promise<void> {
  if (ref.kind === "subtask") await tx.$queryRaw`SELECT id FROM subtask WHERE id = ${ref.id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM work_item WHERE id = ${ref.id} FOR UPDATE`;
}

/**
 * Kiểm quyền sửa việc, trả space. work_item: assertWorkItemAccess(edit). Subtask: assertSubtaskAccess(edit) — quyền sửa việc cha,
 * HOẶC subtask của mình (được giao / mình tạo) như người bấm trên panel; bot được giao subtask của US người khác vẫn ghi được.
 */
export async function editableRef(session: AuthzSession, ref: TaskRef): Promise<{ spaceId: string }> {
  const spaceId =
    ref.kind === "subtask"
      ? (await assertSubtaskAccess(session, ref.id, "edit")).workItem.spaceId
      : (await assertWorkItemAccess(session, ref.id, "edit")).spaceId;
  if (!spaceId) throw new AgentApiError(400, "Task không thuộc space nào");
  return { spaceId };
}

/**
 * Lúc việc vào trạng thái AI hiện tại = dòng lịch sử "aiState" mới nhất (task_activity | subtask_activity). Không có dòng nào → null.
 * Dùng để biết bình luận người viết SAU khi việc tới bước này (send-back-model.ts, pending.ts roleNeededFor).
 */
export async function aiStateEnteredAt(tx: Tx | typeof db, ref: TaskRef): Promise<Date | null> {
  const args = { where: { field: "aiState" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } } as const;
  const row =
    ref.kind === "subtask"
      ? await tx.subtaskActivity.findFirst({ ...args, where: { ...args.where, subtaskId: ref.id } })
      : await tx.taskActivity.findFirst({ ...args, where: { ...args.where, workItemId: ref.id } });
  return row?.createdAt ?? null;
}
