"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, requireGoalViewer } from "@/lib/goal-access";
import { getBizT, prepareBizWrite, syncGoalProjects } from "@/lib/ceo/goal-business-server";
import { CEO_PATH } from "@/lib/ceo/ceo-overview-model";

// Trường "Mục tiêu kinh doanh" của Goal (OGS-78): cờ, đơn vị, hướng đo, mức cần đạt, kỳ đo, nguồn + liên kết dự án.
// Cần được xem Goals (requireGoalViewer — OGS-267: CEO có goals.view) + "Xem Tổng quan CEO"; đặt mức VND cần thêm finance.view (goal-business-model.ts resolveBizWrite).
// Không mở cho agent / MCP (OS_BLOCKED_MODULES).

export async function saveGoalBusiness(goalId: string, input: unknown): Promise<void> {
  const session = await requireGoalViewer();
  const id = assertId(goalId, "Mã goal");
  const existing = await db.goal.findUnique({ where: { id }, select: { unit: true, targetValue: true } });
  if (!existing) throw new ActionError((await getBizT()).errors.goalNotFound);
  const { goal, projectIds } = await prepareBizWrite(
    session,
    { unit: existing.unit, targetValue: existing.targetValue == null ? null : Number(existing.targetValue) },
    input,
  );
  await db.$transaction(async (tx) => {
    await tx.goal.update({ where: { id }, data: goal });
    if (projectIds) await syncGoalProjects(tx, session, id, projectIds);
  });
  revalidatePath("/goals");
  revalidatePath(`/goals/${id}`);
  revalidatePath(CEO_PATH);
}
