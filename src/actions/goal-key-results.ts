"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertId, requireGoalEditor, requireKeyResultEditor } from "@/lib/goal-access";
import { createKeyResultSchema, parseInput, updateKeyResultSchema } from "@/lib/validations/goal";
import { ActionError } from "@/lib/action-error";

// Key Result NHẬP TAY — như goal nhưng là lá (không KR con). Trạng thái/điểm/ngày mục tiêu/Current đổi qua
// update (goal-updates.ts); Target sửa trực tiếp ở đây.
// Quyền (goal-rules.ts): thêm / xoá KR = sửa goal; sửa KR = sửa được goal, hoặc PIC của KR có goals.edit_own.

function revalidateGoal(goalId: string) {
  revalidatePath("/goals");
  revalidatePath(`/goals/${goalId}`);
}

export async function createKeyResult(input: unknown) {
  const data = parseInput(createKeyResultSchema, input);
  await requireGoalEditor(data.goalId);
  const last = await db.goalKeyResult.findFirst({
    where: { goalId: data.goalId },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  const kr = await db.goalKeyResult.create({
    data: {
      goalId: data.goalId,
      title: data.title,
      description: data.description?.trim() || null,
      ownerId: data.ownerId ?? null,
      startDate: data.startDate ?? null,
      endDate: data.endDate ?? null,
      targetValue: data.targetValue ?? null,
      currentValue: data.currentValue ?? null,
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
    select: { id: true },
  });
  revalidateGoal(data.goalId);
  return kr;
}

export async function updateKeyResult(id: string, input: unknown) {
  const { kr } = await requireKeyResultEditor(id);
  const data = parseInput(updateKeyResultSchema, input);

  // Ngày mục tiêu chỉ đổi qua update → chỉ cần kiểm ngày bắt đầu mới không sau ngày mục tiêu đang lưu.
  if (data.startDate) {
    const cur = await db.goalKeyResult.findUnique({ where: { id }, select: { endDate: true } });
    if (cur?.endDate && cur.endDate < data.startDate) throw new ActionError("Ngày bắt đầu phải trước ngày mục tiêu");
  }

  const update = { ...data };
  if (update.description !== undefined && !update.description?.trim()) update.description = null;
  await db.goalKeyResult.update({ where: { id }, data: update });
  revalidateGoal(kr.goalId);
}

export async function deleteKeyResult(rawId: string) {
  const id = assertId(rawId, "Mã Key Result");
  const kr = await db.goalKeyResult.findUnique({ where: { id }, select: { goalId: true } });
  if (!kr) return;
  await requireGoalEditor(kr.goalId);
  await db.goalKeyResult.delete({ where: { id } });
  revalidateGoal(kr.goalId);
}
