import type { Prisma } from "@prisma/client";

// Lịch sử subtask (bảng subtask_activity): đổi người làm / trạng thái / người phụ trách — "người đã giao" và lọc "giao gần đây" của agent đọc lại.
// KHÔNG ghi task_activity của việc cha (báo cáo sprint / tuần / KPI đọc task_activity theo việc). Không import DB → test được.

/** managerId không truyền = null (vd lời gọi chỉ đổi trạng thái). */
type SubtaskLogged = { assigneeId: string | null; status: string; managerId?: string | null };
/** Giá trị mới: undefined = không đổi trường đó. */
type SubtaskNext = { assigneeId?: string | null; status?: string; managerId?: string | null };
/** db / tx của Prisma (chỉ cần createMany) — test truyền bản giả. */
type ActivityClient = { subtaskActivity: { createMany(args: { data: Prisma.SubtaskActivityCreateManyInput[] }): PromiseLike<unknown> } };

const LOGGED_FIELDS = ["assigneeId", "status", "managerId"] as const;

/** 1 dòng cho mỗi trường thật sự đổi (assigneeId, status, managerId). */
export function subtaskChanges(before: SubtaskLogged, next: SubtaskNext): { field: string; oldValue: string | null; newValue: string | null }[] {
  return LOGGED_FIELDS.flatMap((field) => {
    const value = next[field];
    const old = before[field] ?? null;
    return value === undefined || value === old ? [] : [{ field, oldValue: old, newValue: value }];
  });
}

/** Ghi lịch sử các trường đổi (userId = người bấm / bot gọi). Không đổi gì → không ghi. */
export async function logSubtaskChanges(
  client: ActivityClient,
  subtaskId: string,
  userId: string,
  before: SubtaskLogged,
  next: SubtaskNext,
): Promise<void> {
  const rows = subtaskChanges(before, next);
  if (rows.length === 0) return;
  await client.subtaskActivity.createMany({ data: rows.map((row) => ({ subtaskId, userId, ...row })) });
}
