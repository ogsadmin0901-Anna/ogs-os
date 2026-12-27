import "server-only";
import type { AuthzSession } from "@/lib/authz";
import { findArchivedIds, findDeleteFlags, type DeleteFlagItem, type DeleteFlagSubtask } from "@/lib/my-work-archive";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import type { Ymd } from "@/lib/calendar-time";

// OGS-306 — phần máy chủ của dòng việc dùng chung (src/lib/task-row/task-row-model.ts): cờ "đã lưu trữ" (riêng người xem) + "hiện Xoá" cho cả
// danh sách trong 1 lượt — dùng lại đúng hàm của màn Việc của tôi (my-work-archive.ts): 1 truy vấn work_item_archive cho cả danh sách, quyền
// của người xem lấy 1 lần theo từng space rồi so người tạo từng dòng (không truy vấn riêng từng dòng — danh sách Nhãn tới 500 việc).

export interface TaskRowFlags {
  archived: { items: Set<string>; subtasks: Set<string> };
  deletable: { items: Set<string>; subtasks: Set<string> };
}

/** Cờ Lưu trữ / Xoá của các việc + việc con đang hiện (dòng thiếu space → không có Xoá). */
export async function loadTaskRowFlags(
  session: AuthzSession,
  items: readonly DeleteFlagItem[],
  subtasks: readonly DeleteFlagSubtask[] = [],
): Promise<TaskRowFlags> {
  const [archived, deletable] = await Promise.all([
    findArchivedIds(
      session.user.id,
      items.map((r) => r.id),
      subtasks.map((r) => r.id),
    ),
    findDeleteFlags(
      session,
      items.filter((r) => r.spaceId),
      subtasks.filter((r) => r.spaceId),
    ),
  ]);
  return { archived, deletable };
}

/** Cột @db.Date → "YYYY-MM-DD" (UTC-midnight của đúng ngày lịch). */
export const ymdOfDate = (d: Date | null | undefined): Ymd | null => (d ? (d.toISOString().slice(0, 10) as Ymd) : null);

/** Hạn của việc: ngày (cột deadline) + giờ GMT+7 (cột deadlineAt) như màn Việc của tôi. */
export function itemDue(row: { deadline: Date | null; deadlineAt: Date | null }): { deadline: Ymd | null; deadlineTime: string | null } {
  return { deadline: ymdOfDate(row.deadline), deadlineTime: row.deadline ? dueTimeOf(row.deadlineAt) : null };
}
