"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertId, requireGoalNoteWriter, requireGoalViewer } from "@/lib/goal-access";
import { canModifyGoalNote } from "@/lib/goal-rules";
import { createGoalNoteSchema, parseInput, updateGoalNoteSchema } from "@/lib/validations/goal";
import type { GoalNoteItem } from "@/lib/goal-types";
import { ActionError } from "@/lib/action-error";
import { CEO_PATH } from "@/lib/ceo/ceo-overview-model";
import { getBizT } from "@/lib/ceo/goal-business-server";

// Learnings / Risks / Decisions của goal (tab như Atlassian Goals). Thêm: sửa được goal, hoặc PIC của 1 KR trong goal
// (goals.edit_own) — goal-rules.ts canWriteGoalNotes.

const NOTE_SELECT = {
  id: true,
  goalId: true,
  kind: true,
  title: true,
  body: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true, avatarUrl: true } },
  // OGS-78 — trường riêng của Decision.
  decider: { select: { id: true, name: true, avatarUrl: true } },
  dueDate: true,
  reason: true,
  status: true,
} as const;

/** Người quyết phải là tài khoản có thật. */
async function assertDecider(deciderId: string | null | undefined) {
  if (!deciderId) return;
  const user = await db.user.findUnique({ where: { id: deciderId }, select: { id: true } });
  if (!user) throw new ActionError((await getBizT()).errors.deciderNotFound);
}

function revalidateGoal(goalId: string) {
  revalidatePath(`/goals/${goalId}`);
  // Decision của mục tiêu kinh doanh hiện ở khối Việc cần quyết (OGS-78).
  revalidatePath(CEO_PATH);
}

export async function getGoalNotes(goalId: string): Promise<GoalNoteItem[]> {
  await requireGoalViewer();
  return db.goalNote.findMany({ where: { goalId: assertId(goalId, "goalId") }, select: NOTE_SELECT, orderBy: { createdAt: "desc" } });
}

export async function createGoalNote(input: unknown) {
  const data = parseInput(createGoalNoteSchema, input);
  const { session } = await requireGoalNoteWriter(data.goalId);
  const isDecision = data.kind === "DECISION";
  if (isDecision) await assertDecider(data.deciderId);
  const note = await db.goalNote.create({
    data: {
      goalId: data.goalId,
      kind: data.kind,
      title: data.title,
      body: data.body?.trim() || null,
      authorId: session.user.id,
      // Decision (OGS-78): mặc định Chờ quyết.
      ...(isDecision
        ? { deciderId: data.deciderId ?? null, dueDate: data.dueDate ?? null, reason: data.reason?.trim() || null }
        : {}),
    },
    select: { id: true },
  });
  revalidateGoal(data.goalId);
  return note;
}

/**
 * Sửa / xoá / đánh dấu xử lý (goal-rules.ts canModifyGoalNote): ai sửa được goal → mọi mục; người ghi khác (PIC của KR)
 * → chỉ mục do CHÍNH mình viết, khi vẫn còn quyền thêm mục (không sửa được Decision/Learning của người khác).
 */
async function loadNoteForWrite(id: string) {
  const note = await db.goalNote.findUnique({
    where: { id: assertId(id) },
    select: { id: true, goalId: true, authorId: true, kind: true },
  });
  if (!note) throw new ActionError("Mục này không còn tồn tại");
  // Chưa có quyền thêm mục → ném luôn (canWrite = true từ đây).
  const { session, canEdit } = await requireGoalNoteWriter(note.goalId);
  if (!canModifyGoalNote(canEdit, true, note.authorId === session.user.id)) {
    throw new ActionError("Chỉ người viết hoặc người sửa được goal mới sửa / xoá được mục này");
  }
  return note;
}

export async function updateGoalNote(id: string, input: unknown) {
  const note = await loadNoteForWrite(id);
  const data = parseInput(updateGoalNoteSchema, input);
  const isDecision = note.kind === "DECISION";
  if (isDecision) await assertDecider(data.deciderId);
  await db.goalNote.update({
    where: { id: note.id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.body !== undefined ? { body: data.body?.trim() || null } : {}),
      // "Đã xử lý" chỉ có nghĩa với Risk.
      ...(data.resolved !== undefined && note.kind === "RISK" ? { resolvedAt: data.resolved ? new Date() : null } : {}),
      // Người quyết / hạn / lý do / trạng thái chỉ có nghĩa với Decision (OGS-78). Chờ quyết ↔ Đã quyết / Hủy (mở lại được).
      ...(isDecision && data.deciderId !== undefined ? { deciderId: data.deciderId } : {}),
      ...(isDecision && data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
      ...(isDecision && data.reason !== undefined ? { reason: data.reason?.trim() || null } : {}),
      ...(isDecision && data.status !== undefined ? { status: data.status } : {}),
    },
  });
  revalidateGoal(note.goalId);
}

export async function deleteGoalNote(id: string) {
  const note = await loadNoteForWrite(id);
  await db.goalNote.delete({ where: { id: note.id } });
  revalidateGoal(note.goalId);
}
