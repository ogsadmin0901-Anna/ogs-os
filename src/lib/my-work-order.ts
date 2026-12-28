import "server-only";
import { db } from "@/lib/db";
import { parseMyWorkSort, type MyWorkSort } from "@/lib/my-work-order-model";

// OGS-334 — phần máy chủ của "Sắp xếp: Theo hạn / Tự xếp" (bảng Công việc V3): đọc thứ tự riêng của người xem (bảng user_work_item_order)
// cho các việc đang tải + lựa chọn Sắp xếp đã lưu (cột user.my_work_sort). Gọi từ src/lib/my-work.ts (loadMyWork) — 2 truy vấn cố định.
// Lưu: src/actions/my-work-order.ts. Luật: src/lib/my-work-order-model.ts.

/** Số thứ tự của người xem cho các việc / việc con đang tải — khoá "item:<id>" | "subtask:<id>". Việc chưa kéo lần nào không có khoá. */
export async function findMyOrder(userId: string, itemIds: readonly string[], subtaskIds: readonly string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (itemIds.length === 0 && subtaskIds.length === 0) return out;
  const rows = await db.userWorkItemOrder.findMany({
    where: { userId, OR: [{ workItemId: { in: [...itemIds] } }, { subtaskId: { in: [...subtaskIds] } }] },
    select: { workItemId: true, subtaskId: true, order: true },
  });
  for (const row of rows) {
    if (row.workItemId) out[`item:${row.workItemId}`] = row.order;
    else if (row.subtaskId) out[`subtask:${row.subtaskId}`] = row.order;
  }
  return out;
}

/** Lựa chọn Sắp xếp đã lưu của người xem (chưa chọn / lỗi đọc → Theo hạn). */
export async function findMyWorkSort(userId: string): Promise<MyWorkSort> {
  const row = await db.user.findUnique({ where: { id: userId }, select: { myWorkSort: true } });
  return parseMyWorkSort(row?.myWorkSort);
}
