"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin } from "@/lib/permissions";
import { readableWorkItemWhere, WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { getAgentUserIds } from "@/lib/system-users-server";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { parseInput } from "@/lib/validations/goal";
import { isClosedStatus, WORK_ITEM_STATUSES, type WorkStatus } from "@/lib/work-item-status";
import { STATUS_GATE_MSG } from "@/lib/work-item-status-model";
import { updateSubItem, updateWorkItem } from "@/actions/work-items";
import {
  COMPLETE_ELIGIBILITY_MAX,
  COMPLETE_TASK_MSG,
  canUndoComplete,
  completeButtonVisible,
  completeDeniedReason,
  completeModeOf,
  completeTargetStatus,
  openChildrenCount,
  type CompleteMode,
  type CompleteTaskKind,
  type CompleteTaskRef,
} from "@/lib/complete-task-model";
import { TASK_REVIEW_MSG } from "@/lib/task-review-model";
import { MY_TASK_QUICK_MSG, REOPEN_STATUS } from "@/lib/my-task-quick-model";
import type { ParentCloseOffer } from "@/lib/parent-close-model";

// Nút "Hoàn thành" / "Gửi duyệt" 1 chạm (OGS-136) — luật: src/lib/complete-task-model.ts. Server kiểm RIÊNG cho nút này: người làm /
// người phụ trách / Admin hệ thống, không phải việc của Agent. Ghi trạng thái vẫn qua updateWorkItem (status gate, Bug liên kết,
// đóng dây chuyền, automation, thông báo) / updateSubItem — quyền sửa của space vẫn áp như mọi lối khác. Các lối đổi trạng thái khác
// (menu trạng thái, kéo thả) không đổi quyền.

const idSchema = z.string().min(1).max(40);
const refSchema = z.object({ kind: z.enum(["item", "subtask"]), id: idSchema });
const statusSchema = z.enum(WORK_ITEM_STATUSES);
const eligibilitySchema = z.array(refSchema).max(COMPLETE_ELIGIBILITY_MAX);
const completeSchema = z.object({ task: refSchema, force: z.boolean().optional() });
const undoSchema = z.object({
  task: refSchema,
  from: statusSchema,
  to: statusSchema,
  blockedReason: z.string().max(2000).nullish(),
});

/** Việc nút được bấm: quyền, kiểu nút, trạng thái hiện tại. */
interface CompleteSubject {
  ref: CompleteTaskRef;
  status: WorkStatus;
  assigneeId: string | null;
  managerId: string | null;
  mode: CompleteMode;
  blockedReason: string | null;
}

const ITEM_SELECT = {
  id: true, status: true, assigneeId: true, managerId: true, reviewerId: true, approverId: true, blockedReason: true,
  space: { select: { type: true } },
} as const;
const SUBTASK_SELECT = { id: true, status: true, assigneeId: true, managerId: true, workItem: { select: { managerId: true } } } as const;

async function loadSubjects(session: AuthSession, refs: readonly CompleteTaskRef[]): Promise<CompleteSubject[]> {
  const ids = (kind: CompleteTaskKind) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.id))];
  const itemIds = ids("item");
  const subtaskIds = ids("subtask");
  const readable = readableWorkItemWhere(session);
  const [items, subtasks] = await Promise.all([
    itemIds.length > 0 ? db.workItem.findMany({ where: { AND: [{ id: { in: itemIds } }, readable] }, select: ITEM_SELECT }) : [],
    subtaskIds.length > 0 ? db.subtask.findMany({ where: { id: { in: subtaskIds }, workItem: readable }, select: SUBTASK_SELECT }) : [],
  ]);
  return [
    ...items.map((row) => ({
      ref: { kind: "item" as const, id: row.id },
      status: row.status,
      assigneeId: row.assigneeId,
      managerId: row.managerId,
      // OGS-153 / OGS-172: có Người duyệt hoặc space HR & FIN (trình thẳng CEO) → nút "Gửi duyệt" mở hộp Trình (kết quả bắt buộc).
      mode: completeModeOf("item", row, { hrFin: isHrFinSpaceType(row.space?.type) }),
      blockedReason: row.blockedReason,
    })),
    ...subtasks.map((row) => ({
      ref: { kind: "subtask" as const, id: row.id },
      status: row.status,
      assigneeId: row.assigneeId,
      // Người phụ trách của việc con trống → của việc cha.
      managerId: row.managerId ?? row.workItem.managerId,
      mode: "complete" as const,
      blockedReason: null,
    })),
  ];
}

async function deniedReasonOf(session: AuthSession, subject: CompleteSubject): Promise<string | null> {
  return completeDeniedReason({
    viewerId: session.user.id,
    isAdmin: isSystemAdmin(session),
    assigneeId: subject.assigneeId,
    managerId: subject.managerId,
    agentIds: await getAgentUserIds(),
  });
}

/** Nạp 1 việc + kiểm quyền nút; không xem được → WORK_ITEM_NOT_FOUND, không được bấm → câu lý do. */
async function loadAllowedSubject(session: AuthSession, ref: CompleteTaskRef): Promise<CompleteSubject> {
  const [subject] = await loadSubjects(session, [ref]);
  if (!subject) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const denied = await deniedReasonOf(session, subject);
  if (denied) throw new ActionError(denied);
  return subject;
}

/**
 * Việc nào trong danh sách người xem được bấm nút (và kiểu nút). Việc không xem được / không được bấm → không có trong kết quả.
 * Không phụ thuộc trạng thái (client tự ẩn nút khi việc đã Xong — completeButtonVisible).
 */
export async function getCompleteEligibility(refs: CompleteTaskRef[]): Promise<{ kind: CompleteTaskKind; id: string; mode: CompleteMode }[]> {
  const session = await requireAuth();
  const input = parseInput(eligibilitySchema, refs);
  if (input.length === 0) return [];
  const subjects = await loadSubjects(session, input);
  const allowed: { kind: CompleteTaskKind; id: string; mode: CompleteMode }[] = [];
  for (const subject of subjects) {
    if (!(await deniedReasonOf(session, subject))) allowed.push({ ...subject.ref, mode: subject.mode });
  }
  return allowed;
}

export type CompleteTaskResult =
  /** Còn việc con chưa xong — hỏi lại rồi gửi force = true. */
  | { result: "confirm"; openChildren: number }
  /** Loại việc bắt buộc minh chứng mà chưa có — mở chi tiết việc. Trạng thái không đổi. */
  | { result: "evidence"; message: string }
  /**
   * Đã lưu. from / blockedReason dùng cho Hoàn tác. OGS-239: `parentReadyToClose` = việc con cuối cùng của việc cha vừa xong → giao diện
   * hỏi "Đóng luôn việc cha?" (việc cha không tự đóng).
   */
  | { result: "done"; from: WorkStatus; to: WorkStatus; blockedReason: string | null; parentReadyToClose: ParentCloseOffer | null };

async function openChildrenOf(ref: CompleteTaskRef): Promise<number> {
  if (ref.kind === "subtask") return 0;
  const [subtasks, children] = await Promise.all([
    db.subtask.findMany({ where: { workItemId: ref.id }, select: { status: true } }),
    db.workItem.findMany({ where: { parentId: ref.id }, select: { status: true } }),
  ]);
  return openChildrenCount([...subtasks, ...children].map((row) => row.status));
}

/** Bấm "Hoàn thành" / "Gửi duyệt": việc → Xong (hoặc Chờ duyệt khi có Người duyệt). */
export async function completeTaskFromButton(input: { task: CompleteTaskRef; force?: boolean }): Promise<CompleteTaskResult> {
  const session = await requireAuth();
  const { task, force } = parseInput(completeSchema, input);
  const subject = await loadAllowedSubject(session, task);
  if (!completeButtonVisible(subject.status, subject.mode)) throw new ActionError(COMPLETE_TASK_MSG.alreadyClosed);
  // OGS-153: việc có Người duyệt gửi qua hộp Gửi duyệt (bắt buộc kết quả — src/actions/task-review.ts submitTaskForReview).
  if (subject.mode === "submit") throw new ActionError(TASK_REVIEW_MSG.needResult);
  if (!force) {
    const openChildren = await openChildrenOf(task);
    if (openChildren > 0) return { result: "confirm", openChildren };
  }
  const to = completeTargetStatus(subject.mode);
  let parentReadyToClose: ParentCloseOffer | null = null;
  try {
    if (task.kind === "subtask") parentReadyToClose = (await updateSubItem(task.id, { status: to })).parentReadyToClose;
    else await updateWorkItem(task.id, { status: to });
  } catch (err) {
    if (err instanceof ActionError && err.message === STATUS_GATE_MSG.needEvidence) return { result: "evidence", message: err.message };
    throw err;
  }
  return { result: "done", from: subject.status, to, blockedReason: subject.blockedReason, parentReadyToClose };
}

/** Bấm "Hoàn tác" trên toast: trả đúng trạng thái trước khi bấm (không gỡ thông báo / automation đã chạy). */
export async function undoCompleteFromButton(input: {
  task: CompleteTaskRef;
  from: WorkStatus;
  to: WorkStatus;
  blockedReason?: string | null;
}): Promise<{ status: WorkStatus }> {
  const session = await requireAuth();
  const { task, from, to, blockedReason } = parseInput(undoSchema, input);
  const subject = await loadAllowedSubject(session, task);
  if (!canUndoComplete(subject.status, to, from) || isClosedStatus(from)) throw new ActionError(COMPLETE_TASK_MSG.undoStale);
  if (task.kind === "subtask") await updateSubItem(task.id, { status: from });
  else await updateWorkItem(task.id, from === "BLOCKED" ? { status: from, blockedReason: blockedReason ?? null } : { status: from });
  return { status: from };
}

/**
 * OGS-189: bỏ tick việc Hoàn thành ở màn Việc của tôi → Cần làm. Cùng quyền với nút Hoàn thành (người làm / người phụ trách / Admin, không
 * phải việc của Agent); ghi qua updateWorkItem / updateSubItem như mọi lối đổi trạng thái khác.
 */
export async function reopenTaskFromButton(input: { task: CompleteTaskRef }): Promise<{ from: WorkStatus; to: WorkStatus }> {
  const session = await requireAuth();
  const { task } = parseInput(z.object({ task: refSchema }), input);
  const subject = await loadAllowedSubject(session, task);
  if (subject.status !== "DONE") throw new ActionError(MY_TASK_QUICK_MSG.reopenOnlyDone);
  if (task.kind === "subtask") await updateSubItem(task.id, { status: REOPEN_STATUS });
  else await updateWorkItem(task.id, { status: REOPEN_STATUS });
  return { from: subject.status, to: REOPEN_STATUS };
}
