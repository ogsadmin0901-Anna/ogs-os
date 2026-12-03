"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { assertWorkItemAccess } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { updateWorkItem } from "@/actions/work-items";
import { moveToSprint } from "@/actions/sprints";
import {
  orderSprintChoices,
  orderSprintHistory,
  sprintToDropOnChange,
  type SprintChoice,
  type SprintHistoryEntry,
} from "@/lib/sprint-history";

// Danh sách sprint 1 việc đã đi qua (bảng work_item_sprint — trigger DB ghi mỗi lần sprintId đổi, schema.prisma
// WorkItemSprint). Xem: quyền đọc việc. Gỡ (ghi sai): quyền sửa việc; gỡ đúng sprint hiện tại → việc về backlog qua
// updateWorkItem (ghi lịch sử, cùng luật như đổi Sprint trong form). Chọn / đổi sprint ngay trong mục Sprint (EXC-1789):
// moveToSprint (cùng luật Backlog / Timeline: quyền sửa, chặn sprint đã xong, chặn việc còn ở Discovery).

const idSchema = z.string().min(1).max(40);

const ymd = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

async function loadSprintHistory(workItemId: string): Promise<SprintHistoryEntry[]> {
  const [item, rows] = await Promise.all([
    db.workItem.findUnique({ where: { id: workItemId }, select: { sprintId: true } }),
    db.workItemSprint.findMany({
      where: { workItemId },
      select: { addedAt: true, sprint: { select: { id: true, name: true, status: true, startDate: true, endDate: true } } },
    }),
  ]);
  return orderSprintHistory(
    rows.map(({ addedAt, sprint }) => ({
      sprintId: sprint.id,
      name: sprint.name,
      status: sprint.status,
      startDate: ymd(sprint.startDate),
      endDate: ymd(sprint.endDate),
      addedAt: addedAt.toISOString(),
      current: item?.sprintId === sprint.id,
    })),
  );
}

export async function getWorkItemSprints(workItemId: string): Promise<SprintHistoryEntry[]> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, parseInput(idSchema, workItemId), "read");
  return loadSprintHistory(item.id);
}

/** Gỡ việc khỏi 1 sprint trong danh sách. Trả danh sách mới. */
export async function removeWorkItemFromSprint(workItemId: string, sprintId: string): Promise<SprintHistoryEntry[]> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, parseInput(idSchema, workItemId), "edit");
  const targetId = parseInput(idSchema, sprintId);
  const current = await db.workItem.findUnique({ where: { id: item.id }, select: { sprintId: true } });
  if (current?.sprintId === targetId) await updateWorkItem(item.id, { sprintId: null });
  await db.workItemSprint.deleteMany({ where: { workItemId: item.id, sprintId: targetId } });
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}`);
  return loadSprintHistory(item.id);
}

/** Sprint của space chọn được cho việc (đang chạy / sắp tới) — ô chọn trong mục Sprint, chỉ người sửa được việc. */
export async function getWorkItemSprintChoices(workItemId: string): Promise<SprintChoice[]> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, parseInput(idSchema, workItemId), "edit");
  if (!item.spaceId) return [];
  const rows = await db.sprint.findMany({
    where: { spaceId: item.spaceId, status: { in: ["PLANNING", "ACTIVE"] } },
    select: { id: true, name: true, status: true, startDate: true },
    orderBy: { createdAt: "asc" },
  });
  return orderSprintChoices(rows.map((row) => ({ ...row, startDate: ymd(row.startDate) })));
}

/**
 * Đưa việc vào sprint / đổi sprint / về Backlog (sprintId = null). Trả danh sách sprint mới.
 * Sprint cũ chưa xong bị bỏ khỏi danh sách (coi là chọn nhầm), đã xong thì giữ — EXC-1789 G3.
 */
export async function changeWorkItemSprint(workItemId: string, sprintId: string | null): Promise<SprintHistoryEntry[]> {
  const session = await requireAuth();
  const item = await assertWorkItemAccess(session, parseInput(idSchema, workItemId), "edit");
  const targetId = sprintId === null ? null : parseInput(idSchema, sprintId);
  const before = await db.workItem.findUnique({
    where: { id: item.id },
    select: { sprintId: true, sprint: { select: { status: true } } },
  });
  const previous = before?.sprintId && before.sprint ? { sprintId: before.sprintId, status: before.sprint.status } : null;
  if ((before?.sprintId ?? null) === targetId) return loadSprintHistory(item.id);
  await moveToSprint(item.id, targetId);
  const drop = sprintToDropOnChange(previous, targetId);
  if (drop) await db.workItemSprint.deleteMany({ where: { workItemId: item.id, sprintId: drop } });
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}`);
  return loadSprintHistory(item.id);
}
