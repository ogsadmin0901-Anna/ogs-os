import type { Prisma } from "@prisma/client";

// Công việc tuần / Toàn đội / Theo sản phẩm chỉ tính việc THUỘC SPRINT của tuần (owner 2026-11-03: "phải theo sprint" —
// việc ngoài sprint, vd subtask của US nằm ở Backlog, không vào % tuần). Thuộc sprint của tuần = việc (subtask: việc cha)
// đã từng ở 1 sprint (work_item_sprint) có ngày trùng tuần: bắt đầu trước khi hết tuần và kết thúc từ đầu tuần trở đi.
// Theo NGÀY chứ không theo trạng thái → sprint quên bấm Start vẫn tính; sprint đang chạy quá hạn (chưa Complete) vẫn tính
// tới tuần hiện tại (không lan sang tuần tương lai — việc dở chỉ sang tuần sau khi được đẩy sang sprint sau); sprint chưa
// đặt ngày kết thúc tính từ ngày bắt đầu trở đi.

/** `dayFrom` / `dayTo`: cột @db.Date của [T2, T2 tuần sau) · `started`: tuần đã bắt đầu (T2 ≤ hôm nay). */
export function weekSprintWhere(dayFrom: Date, dayTo: Date, started: boolean): Prisma.WorkItemWhereInput {
  const ends: Prisma.SprintWhereInput[] = [{ endDate: { gte: dayFrom } }, { endDate: null }];
  return {
    sprintHistory: {
      some: { sprint: { startDate: { lt: dayTo }, OR: started ? [...ends, { status: "ACTIVE" }] : ends } },
    },
  };
}

/** Ngày dạng "YYYY-MM-DD" (so chuỗi được). */
type YmdText = string;

export interface WeekSprintDates {
  status: string;
  startDate: YmdText | null;
  endDate: YmdText | null;
}

/**
 * Cùng luật weekSprintWhere nhưng chạy trên dữ liệu đã đọc (check-in dự án EXC-2034 cần biết sprint nào để ghi tên).
 * `weekStart` = T2, `nextWeekStart` = T2 tuần sau. Sprint chưa có ngày bắt đầu không tính (như điều kiện `lt` của Prisma).
 */
export function isWeekSprint(sprint: WeekSprintDates, weekStart: YmdText, nextWeekStart: YmdText, started: boolean): boolean {
  if (!sprint.startDate || sprint.startDate >= nextWeekStart) return false;
  if (sprint.endDate === null || sprint.endDate >= weekStart) return true;
  return started && sprint.status === "ACTIVE";
}
