import type { Prisma } from "@prisma/client";
import { OPEN_STATUS } from "@/lib/work-item-status";

// OGS-235 (PO chốt 24/12, giả định G2) — "Việc của tôi" phạm vi "Của tôi" có thêm việc MÌNH TẠO, CHƯA XONG, đang giao cho NGƯỜI KHÁC,
// gắn nhãn "Mình tạo" — giao việc đi không còn làm việc biến mất khỏi danh sách của người tạo. Không làm tab / bộ lọc riêng.
// Quyền xem vẫn theo readableWorkItemWhere (người tạo luôn thấy việc mình tạo theo bảng quyền OGS-174). Luật THUẦN — test cạnh file.

/** Điều kiện Prisma: việc `userId` tạo, chưa xong (không phải Hoàn thành / Đã huỷ), đang có Người làm khác `userId`. */
export function createdForOthersWhere(userId: string): Prisma.WorkItemWhereInput {
  return { reporterId: userId, status: OPEN_STATUS, AND: [{ assigneeId: { not: null } }, { assigneeId: { not: userId } }] };
}

/**
 * Điều kiện người của kế hoạch: `assigneeWhere` (người được giao trong phạm vi) — phạm vi "Của tôi" thêm việc mình tạo đang giao người khác.
 * Phạm vi Team / Toàn công ty giữ nguyên.
 */
export function myPlanPeopleWhere(
  scope: string,
  userId: string,
  assigneeWhere: Prisma.WorkItemWhereInput,
): Prisma.WorkItemWhereInput {
  if (scope !== "mine") return assigneeWhere;
  return { OR: [assigneeWhere, createdForOthersWhere(userId)] };
}

/** Dòng việc hiện nhãn "Mình tạo": phạm vi "Của tôi", mình là người tạo, Người làm là người khác. */
export function isCreatedForOthers(
  scope: string,
  viewerId: string,
  row: { reporterId: string | null; assigneeId: string | null | undefined },
): boolean {
  return scope === "mine" && row.reporterId === viewerId && !!row.assigneeId && row.assigneeId !== viewerId;
}
