import "server-only";
import type { PushRef } from "@/lib/google/os-push-model";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { humanUserWhere } from "@/lib/system-users";
import { logSubtaskChanges } from "@/lib/subtask-activity";
import { schedulePush } from "@/lib/google/os-push";
import {
  canReceive,
  isStaleQueueTask,
  mergeReceivers,
  newQueueRows,
  REASSIGN_MSG, type ReassignTaskKind, type ReassignTaskRef } from "@/lib/users/reassign-model";

// Hàng chờ phân công lại (OGS-168) — đọc / ghi DB. Luật thuần ở reassign-model.ts. Server-only, KHÔNG "use server": người gọi
// (src/actions/users.ts) kiểm quyền trước.

const CLOSED = ["DONE", "CANCELLED"] as const;

/**
 * Khóa `userId` → thêm mục Chờ cho mọi việc + việc con người đó đang làm (chưa Xong / Huỷ), bỏ việc đã có mục Chờ. Chạy trong
 * transaction khóa tài khoản. Unique index một phần (bootstrap.sql) chặn nốt 2 lượt khóa cùng lúc (skipDuplicates). Trả số mục mới.
 */
export async function enqueueOpenTasks(tx: Prisma.TransactionClient, userId: string): Promise<number> {
  const items = await tx.workItem.findMany({ where: { assigneeId: userId, status: { notIn: [...CLOSED] } }, select: { id: true } });
  const subtasks = await tx.subtask.findMany({ where: { assigneeId: userId, status: { notIn: [...CLOSED] } }, select: { id: true } });
  const pending = await tx.reassignQueueItem.findMany({ where: { userId, status: "PENDING" }, select: { workItemId: true, subtaskId: true } });
  const open: ReassignTaskRef[] = [
    ...items.map((i) => ({ kind: "WORK_ITEM" as const, id: i.id })),
    ...subtasks.map((s) => ({ kind: "SUBTASK" as const, id: s.id })),
  ];
  const rows = newQueueRows(userId, open, pending);
  if (rows.length === 0) return 0;
  const created = await tx.reassignQueueItem.createMany({ data: rows, skipDuplicates: true });
  return created.count;
}

export interface ReassignPerson {
  id: string;
  name: string;
}

export interface ReassignQueueRow {
  id: string;
  taskKind: ReassignTaskKind;
  title: string;
  /** Mã việc (TASK-####) — việc con: mã của việc cha. */
  code: string | null;
  /** Link mở việc (việc con: mở việc cha). null = việc không thuộc space nào. */
  href: string | null;
  spaceName: string | null;
  /** Khoá danh sách người nhận (`people`) — id space, "" = việc không thuộc space. */
  spaceKey: string;
  oldUser: ReassignPerson;
  /** Ngày vào hàng chờ (ISO). */
  createdAt: string;
}

export interface ReassignQueueData {
  rows: ReassignQueueRow[];
  /** Người nhận chọn được theo space: tài khoản Đang hoạt động, người thật, thành viên space + Admin hệ thống ("" = chỉ Admin). */
  people: Record<string, ReassignPerson[]>;
}

const SPACE_SELECT = { id: true, name: true } satisfies Prisma.SpaceSelect;

/** Mọi mục đang Chờ (cũ trước) + người nhận chọn được theo space. */
export async function loadReassignQueue(): Promise<ReassignQueueData> {
  const items = await db.reassignQueueItem.findMany({
    where: { status: "PENDING" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      createdAt: true,
      user: { select: { id: true, name: true } },
      workItem: { select: { id: true, title: true, taskCode: true, space: { select: SPACE_SELECT } } },
      subtask: {
        select: { id: true, title: true, workItem: { select: { id: true, taskCode: true, space: { select: SPACE_SELECT } } } },
      },
    },
  });
  const rows: ReassignQueueRow[] = [];
  for (const it of items) {
    const parent = it.workItem ?? it.subtask?.workItem;
    if (!parent) continue;
    const space = parent.space;
    rows.push({
      id: it.id,
      taskKind: it.workItem ? "WORK_ITEM" : "SUBTASK",
      title: it.workItem?.title ?? it.subtask?.title ?? "",
      code: parent.taskCode,
      href: space ? `/spaces/${space.id}/work-items/${parent.id}` : null,
      spaceName: space?.name ?? null,
      spaceKey: space?.id ?? "",
      oldUser: it.user,
      createdAt: it.createdAt.toISOString(),
    });
  }
  const spaceIds = [...new Set(rows.map((r) => r.spaceKey).filter(Boolean))];
  const active = { accountStatus: "ACTIVE" as const, ...humanUserWhere() };
  const [members, admins] = await Promise.all([
    spaceIds.length
      ? db.spaceMember.findMany({
          where: { spaceId: { in: spaceIds }, user: active },
          select: { spaceId: true, user: { select: { id: true, name: true } } },
        })
      : Promise.resolve([]),
    // Admin hệ thống vào được mọi space — assignQueueItem nhận họ cho mọi việc, nên ô chọn cũng có họ.
    rows.length
      ? db.user.findMany({ where: { ...active, role: "ADMIN" }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  const bySpace: Record<string, ReassignPerson[]> = {};
  for (const m of members) (bySpace[m.spaceId] ??= []).push(m.user);
  const people: Record<string, ReassignPerson[]> = {};
  for (const key of new Set(rows.map((r) => r.spaceKey))) {
    const list = mergeReceivers(bySpace[key] ?? [], admins);
    if (list.length) people[key] = list;
  }
  return { rows, people };
}

/**
 * Chọn người nhận cho 1 mục Chờ: đổi người làm của việc / việc con, ghi lịch sử, mục → Đã phân công (cùng 1 transaction; 2 người bấm
 * cùng lúc thì lượt sau báo "đã được phân công"). Việc đã được đổi người làm bằng tay / đã Xong / Huỷ → không đè, chỉ đóng mục rồi báo
 * "việc đã có người nhận".
 */
export async function assignQueueItem(actorId: string, itemId: unknown, receiverId: unknown): Promise<void> {
  const id = assertId(itemId, "Mục hàng chờ");
  const toId = assertId(receiverId, "Người nhận");
  const outcome = await db.$transaction(async (tx): Promise<{ ref: PushRef } | "stale"> => {
    const row = await tx.reassignQueueItem.findUnique({
      where: { id },
      select: {
        userId: true,
        status: true,
        workItem: { select: { id: true, spaceId: true, assigneeId: true, status: true } },
        subtask: { select: { id: true, assigneeId: true, status: true, managerId: true, workItem: { select: { spaceId: true } } } },
      },
    });
    if (!row || (!row.workItem && !row.subtask)) throw new ActionError(REASSIGN_MSG.notFound);
    if (row.status !== "PENDING") throw new ActionError(REASSIGN_MSG.alreadyDone);
    if (toId === row.userId) throw new ActionError(REASSIGN_MSG.sameAsOld);

    const task = row.workItem ?? row.subtask;
    if (task && isStaleQueueTask({ oldUserId: row.userId, assigneeId: task.assigneeId, status: task.status })) {
      const closed = await tx.reassignQueueItem.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "ASSIGNED", assignedToId: task.assigneeId, resolvedAt: new Date(), resolvedById: actorId },
      });
      if (closed.count === 0) throw new ActionError(REASSIGN_MSG.alreadyDone);
      return "stale";
    }

    const spaceId = row.workItem?.spaceId ?? row.subtask?.workItem.spaceId ?? null;
    const receiver = await tx.user.findUnique({ where: { id: toId }, select: { accountStatus: true, role: true } });
    const member = spaceId
      ? await tx.spaceMember.findUnique({ where: { spaceId_userId: { spaceId, userId: toId } }, select: { id: true } })
      : null;
    const inSpace = !!member || receiver?.role === "ADMIN";
    if (!receiver || !canReceive({ accountStatus: receiver.accountStatus, role: receiver.role, inSpace })) {
      throw new ActionError(REASSIGN_MSG.badReceiver);
    }

    // Đổi người làm CÓ ĐIỀU KIỆN (vẫn là người cũ, chưa Xong / Huỷ): ai đó vừa đổi tay giữa lúc đọc và ghi thì không đè.
    const taskWhere = { assigneeId: row.userId, status: { notIn: [...CLOSED] } };
    const moved = row.workItem
      ? await tx.workItem.updateMany({ where: { id: row.workItem.id, ...taskWhere }, data: { assigneeId: toId } })
      : await tx.subtask.updateMany({ where: { id: row.subtask!.id, ...taskWhere }, data: { assigneeId: toId } });
    if (moved.count === 0) {
      const now = row.workItem
        ? await tx.workItem.findUnique({ where: { id: row.workItem.id }, select: { assigneeId: true } })
        : await tx.subtask.findUnique({ where: { id: row.subtask!.id }, select: { assigneeId: true } });
      const closed = await tx.reassignQueueItem.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "ASSIGNED", assignedToId: now?.assigneeId ?? null, resolvedAt: new Date(), resolvedById: actorId },
      });
      if (closed.count === 0) throw new ActionError(REASSIGN_MSG.alreadyDone);
      return "stale";
    }

    const claimed = await tx.reassignQueueItem.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "ASSIGNED", assignedToId: toId, resolvedAt: new Date(), resolvedById: actorId },
    });
    // Lượt bấm khác đã đóng mục → ném lỗi để transaction huỷ luôn lần đổi người làm ở trên.
    if (claimed.count === 0) throw new ActionError(REASSIGN_MSG.alreadyDone);

    if (row.workItem) {
      const item = row.workItem;
      if (item.assigneeId !== toId) {
        await tx.taskActivity.create({
          data: { workItemId: item.id, userId: actorId, field: "assigneeId", oldValue: item.assigneeId, newValue: toId },
        });
      }
      // Bug liên kết đi theo người làm của việc (như updateWorkItem).
      await tx.bug.updateMany({ where: { workItemId: item.id }, data: { assigneeId: toId } });
    } else if (row.subtask) {
      const sub = row.subtask;
      await logSubtaskChanges(tx, sub.id, actorId, sub, { assigneeId: toId });
    }
    return { ref: row.workItem ? { kind: "work_item", id: row.workItem.id } : { kind: "subtask", id: row.subtask!.id } };
  });
  // Ném sau khi transaction đã ghi: mục lỗi thời đã đóng, người dùng tải lại thấy hàng chờ sạch.
  if (outcome === "stale") throw new ActionError(REASSIGN_MSG.taskTaken);
  // OGS-217: đổi PIC → chuyển sự kiện Google sang lịch người nhận (chạy nền).
  schedulePush([outcome.ref]);
}
