import type { Prisma } from "@prisma/client";

// OGS-146: Lịch cá nhân (hạn chót dòng "Cả ngày" + panel "Việc cần làm") gồm việc của space Khách hàng (CRM — dự án & việc của khách,
// OGS-131), chỉ bỏ Deal (cơ hội bán hàng, không xếp lịch). Nhân viên không có quyền "Xem Dự án & Công việc" chỉ làm việc trong Clients
// nên nếu bỏ cả space CRM thì Lịch của họ không còn việc nào. Màn khác của Calendar (tuần, thống kê) vẫn dùng calendarItemWhere.
// THUẦN — test ở calendar-task-scope-model.test.ts.

/** Tên loại work item "Deal" của space CRM. */
export const DEAL_TYPE_NAME = "Deal";

/**
 * Điều kiện Prisma (gộp bằng AND, sau điều kiện quyền space): bỏ space Discovery (đã ngừng); space CRM chỉ bỏ Deal (giữ việc chưa có
 * loại — NOT trên quan hệ nullable sẽ loại nhầm typeId NULL). `spaceId` = chỉ 1 space. Trả mảng mới mỗi lần gọi.
 */
export function calendarTaskScopeWhere(spaceId?: string | null): Prisma.WorkItemWhereInput[] {
  return [
    { space: { type: { not: "DISCOVERY" } } },
    { OR: [{ space: { type: { not: "CRM" } } }, { typeId: null }, { workItemType: { name: { not: DEAL_TYPE_NAME } } }] },
    ...(spaceId ? [{ spaceId }] : []),
  ];
}
