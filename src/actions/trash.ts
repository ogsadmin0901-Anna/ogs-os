"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertId, readableWorkItemWhere, WORK_ITEM_NOT_FOUND, type AuthzSession } from "@/lib/authz";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { schedulePush } from "@/lib/google/os-push";
import { invalidateCache } from "@/lib/cache";
import { runIncludingDeleted } from "@/lib/soft-delete";
import { assertTrashAccess } from "@/lib/trash/trash-server";
import { parseTrashTab, restoreBlockReason, TRASH_HREF, TRASH_MSG, trashAuditEntry, type TrashTab } from "@/lib/trash/trash-model";

// OGS-374 — trang "Đã xoá" + khôi phục Task / Project. CHỈ CEO V6.3 người thật (assertTrashAccess ở dòng đầu mỗi action — Admin, vai khác,
// agent / MCP / token gọi thẳng đều bị từ chối). Đọc dòng đã xoá trong runIncludingDeleted (bỏ lọc xoá mềm; luật Riêng tư vẫn áp).
// Khôi phục = bỏ deletedAt / deletedById: mã, lịch sử, bình luận, file, subtask, Bug, liên kết dự án hiện lại đủ (chúng chưa từng bị xoá).
// Mỗi lần khôi phục ghi 1 dòng audit_log. Không có xoá vĩnh viễn.

const LIST_MAX = 500;
const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc đã bị xoá";

export interface TrashRow {
  id: string;
  /** TASK-#### / PRJ###; chưa có → null. */
  code: string | null;
  title: string;
  spaceId: string | null;
  spaceName: string | null;
  deletedByName: string | null;
  /** ISO. */
  deletedAt: string;
  /** Task: việc cha (không phải Epic) còn đang ở Đã xoá → không khôi phục được trước (câu báo). */
  blockedReason: string | null;
}

export interface TrashList {
  tab: TrashTab;
  rows: TrashRow[];
  /** Có nhiều hơn LIST_MAX mục (chỉ hiện mục mới xoá nhất). */
  truncated: boolean;
}

const iso = (d: Date | null): string => (d ?? new Date(0)).toISOString();

/** Danh sách mục đã xoá của 1 tab, mới xoá trước. */
export async function listDeletedItems(input: { tab?: string }): Promise<TrashList> {
  const session = await requireAuth();
  await assertTrashAccess(session);
  const tab = parseTrashTab(input?.tab);
  return runIncludingDeleted(async () => (tab === "task" ? listTasks(session) : listProjects()));
}

async function listTasks(session: AuthzSession): Promise<TrashList> {
  const rows = await db.workItem.findMany({
    where: { AND: [{ deletedAt: { not: null } }, readableWorkItemWhere(session)] },
    select: {
      id: true,
      title: true,
      taskCode: true,
      spaceId: true,
      deletedAt: true,
      space: { select: { name: true } },
      deletedBy: { select: { name: true } },
      parent: { select: { deletedAt: true, workItemType: { select: { name: true } } } },
    },
    orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
    take: LIST_MAX + 1,
  });
  return {
    tab: "task",
    truncated: rows.length > LIST_MAX,
    rows: rows.slice(0, LIST_MAX).map((r) => ({
      id: r.id,
      code: r.taskCode,
      title: r.title,
      spaceId: r.spaceId,
      spaceName: r.space?.name ?? null,
      deletedByName: r.deletedBy?.name ?? null,
      deletedAt: iso(r.deletedAt),
      blockedReason: restoreBlockReason({ deleted: true, parent: parentFacts(r.parent) }),
    })),
  };
}

async function listProjects(): Promise<TrashList> {
  const rows = await db.spaceProject.findMany({
    where: { deletedAt: { not: null } },
    select: {
      id: true,
      name: true,
      projectCode: true,
      spaceId: true,
      deletedAt: true,
      space: { select: { name: true } },
      deletedBy: { select: { name: true } },
    },
    orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
    take: LIST_MAX + 1,
  });
  return {
    tab: "project",
    truncated: rows.length > LIST_MAX,
    rows: rows.slice(0, LIST_MAX).map((r) => ({
      id: r.id,
      code: r.projectCode,
      title: r.name,
      spaceId: r.spaceId,
      spaceName: r.space.name,
      deletedByName: r.deletedBy?.name ?? null,
      deletedAt: iso(r.deletedAt),
      blockedReason: null,
    })),
  };
}

function parentFacts(parent: { deletedAt: Date | null; workItemType: { name: string } | null } | null) {
  return parent ? { deleted: parent.deletedAt !== null, isEpic: parent.workItemType?.name === EPIC_TYPE_NAME } : null;
}

function auditData(entry: ReturnType<typeof trashAuditEntry>): Prisma.AuditLogUncheckedCreateInput {
  return { ...entry, before: entry.before as Prisma.InputJsonValue, after: entry.after as Prisma.InputJsonValue };
}

async function actorName(userId: string): Promise<string | null> {
  return (await db.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? null;
}

/** Khôi phục 1 Task (kèm subtask / Bug / bình luận / file của nó). Việc cha (không phải Epic) còn đã xoá → "Khôi phục việc cha trước". */
export async function restoreWorkItem(input: { id: string }): Promise<{ id: string; spaceId: string | null; code: string | null }> {
  const session = await requireAuth();
  await assertTrashAccess(session);
  const id = assertId(input?.id, "Mã work item");
  const name = await actorName(session.user.id);
  const item = await runIncludingDeleted(async () => {
    const row = await db.workItem.findFirst({
      where: { AND: [{ id }, readableWorkItemWhere(session)] },
      select: {
        id: true,
        title: true,
        taskCode: true,
        spaceId: true,
        goalId: true,
        deletedAt: true,
        parent: { select: { deletedAt: true, workItemType: { select: { name: true } } } },
        subtasks: { select: { id: true } },
      },
    });
    if (!row) throw new ActionError(WORK_ITEM_NOT_FOUND);
    const blocked = restoreBlockReason({ deleted: row.deletedAt !== null, parent: parentFacts(row.parent) });
    if (blocked) throw new ActionError(blocked);
    await db.$transaction(async (tx) => {
      const res = await tx.workItem.updateMany({ where: { id: row.id, deletedAt: { not: null } }, data: { deletedAt: null, deletedById: null } });
      if (res.count === 0) throw new ActionError(TRASH_MSG.notDeleted);
      await tx.auditLog.create({
        data: auditData(
          trashAuditEntry({ action: "work_item.restore", actorId: session.user.id, actorName: name, id: row.id, code: row.taskCode, title: row.title, spaceId: row.spaceId }),
        ),
      });
    });
    return row;
  });
  // Google Calendar: đẩy lại sự kiện của việc + subtask có hạn (os-push đọc lại — việc đã hết đánh dấu xoá).
  schedulePush([{ kind: "work_item", id: item.id }, ...item.subtasks.map((s) => ({ kind: "subtask" as const, id: s.id }))]);
  await invalidateCache("dashboard:");
  revalidatePath(TRASH_HREF);
  revalidatePath("/backlog");
  revalidatePath("/bugs");
  if (item.spaceId) revalidatePath(`/spaces/${item.spaceId}`, "layout");
  if (item.goalId) revalidatePath(`/goals/${item.goalId}`);
  return { id: item.id, spaceId: item.spaceId, code: item.taskCode };
}

/** Khôi phục 1 Project: dự án hiện lại, Epic / việc thuộc lại dự án như cũ (liên kết chưa từng bị xoá). */
export async function restoreProject(input: { id: string }): Promise<{ id: string; spaceId: string; code: string | null }> {
  const session = await requireAuth();
  await assertTrashAccess(session);
  const id = assertId(input?.id, "Mã dự án");
  const name = await actorName(session.user.id);
  const project = await runIncludingDeleted(async () => {
    const row = await db.spaceProject.findUnique({ where: { id }, select: { id: true, name: true, projectCode: true, spaceId: true, deletedAt: true } });
    if (!row) throw new ActionError(PROJECT_NOT_FOUND);
    if (!row.deletedAt) throw new ActionError(TRASH_MSG.notDeleted);
    await db.$transaction(async (tx) => {
      const res = await tx.spaceProject.updateMany({ where: { id: row.id, deletedAt: { not: null } }, data: { deletedAt: null, deletedById: null } });
      if (res.count === 0) throw new ActionError(TRASH_MSG.notDeleted);
      await tx.auditLog.create({
        data: auditData(
          trashAuditEntry({ action: "project.restore", actorId: session.user.id, actorName: name, id: row.id, code: row.projectCode, title: row.name, spaceId: row.spaceId }),
        ),
      });
    });
    return row;
  });
  await invalidateCache("dashboard:");
  revalidatePath(TRASH_HREF);
  revalidatePath("/projects");
  revalidatePath(`/spaces/${project.spaceId}`, "layout");
  return { id: project.id, spaceId: project.spaceId, code: project.projectCode };
}
