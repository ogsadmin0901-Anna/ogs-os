import "server-only";
import { db } from "@/lib/db";

// Phần dùng chung của luồng Gửi duyệt / Trình (OGS-153): việc cần đọc, mã việc, link, lần trình gần nhất. Duyệt / Trả sửa 2 cấp (OGS-172):
// src/lib/task-approval-server.ts.

export const REVIEW_ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  spaceId: true,
  assigneeId: true,
  managerId: true,
  reviewerId: true,
  taskCode: true,
  taskNumber: true,
  space: { select: { key: true, type: true } },
} as const;

type ReviewItemRow = {
  id: string;
  title: string;
  taskCode: string | null;
  taskNumber: number | null;
  space: { key: string; type: string } | null;
};

/** Mã việc hiển thị (KEY-12 / mã mới). */
export function reviewItemCode(row: ReviewItemRow): string {
  return row.taskCode ?? (row.space && row.taskNumber != null ? `${row.space.key}-${row.taskNumber}` : "");
}

export const reviewItemHref = (row: { id: string; spaceId: string | null }) => (row.spaceId ? `/spaces/${row.spaceId}/work-items/${row.id}` : null);

/** Lần gửi duyệt gần nhất (lịch sử trạng thái → Chờ duyệt): giờ + người gửi. */
export async function lastSubmission(workItemId: string): Promise<{ at: Date; userId: string } | null> {
  const row = await db.taskActivity.findFirst({
    where: { workItemId, field: "status", newValue: "IN_REVIEW" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, userId: true },
  });
  return row ? { at: row.createdAt, userId: row.userId } : null;
}
