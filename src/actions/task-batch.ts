"use server";

// OGS-370 — tiến độ đợt giao đồng loạt trong chi tiết việc: dòng "Đợt giao: 3/5 xong", bấm vào ra danh sách người + trạng thái từng việc.
// Số đếm tính trên mọi việc còn trong đợt (chỉ con số); danh sách chỉ hiện việc người xem được phép thấy (readableWorkItemWhere).
// Luật thuần: src/lib/tasks/task-batch-model.ts.

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { isId } from "@/lib/ids";
import { readableWorkItemWhere } from "@/lib/authz";
import { taskCode } from "@/lib/crm/customer-work-model";
import { batchProgress } from "@/lib/tasks/task-batch-model";

export interface TaskBatchProgressItem {
  id: string;
  spaceId: string;
  code: string;
  status: string;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  /** Việc đang mở. */
  current: boolean;
}

export interface TaskBatchProgress {
  batchId: string;
  done: number;
  total: number;
  /** Việc người xem thấy được (theo thứ tự mã TASK). */
  items: TaskBatchProgressItem[];
}

/** Tiến độ đợt của 1 việc; việc không thuộc đợt / không xem được → null. */
export async function getTaskBatchProgress(workItemId: string): Promise<TaskBatchProgress | null> {
  const session = await requireAuth();
  if (!isId(workItemId)) return null;
  const readable = readableWorkItemWhere(session);
  const item = await db.workItem.findFirst({ where: { AND: [{ id: workItemId }, readable] }, select: { batchId: true } });
  if (!item?.batchId) return null;
  const batchId = item.batchId;
  const [all, visible] = await Promise.all([
    db.workItem.findMany({ where: { batchId }, select: { status: true } }),
    db.workItem.findMany({
      where: { AND: [{ batchId }, readable] },
      select: {
        id: true,
        spaceId: true,
        status: true,
        taskCode: true,
        taskNumber: true,
        space: { select: { key: true } },
        assignee: { select: { id: true, name: true, avatarUrl: true } },
      },
      orderBy: [{ taskNumber: "asc" }, { id: "asc" }],
    }),
  ]);
  const { done, total } = batchProgress(all);
  return {
    batchId,
    done,
    total,
    items: visible.map((v) => ({
      id: v.id,
      spaceId: v.spaceId ?? "",
      code: v.taskCode ?? taskCode(v.space?.key, v.taskNumber),
      status: v.status,
      assignee: v.assignee ? { id: v.assignee.id, name: v.assignee.name ?? "", avatarUrl: v.assignee.avatarUrl ?? null } : null,
      current: v.id === workItemId,
    })),
  };
}
