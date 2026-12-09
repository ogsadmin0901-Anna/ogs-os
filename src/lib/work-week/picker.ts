import type { CalendarTask } from "@/lib/time-block-types";
import type { WeekTask } from "@/lib/work-week/types";
import { isClosedStatus } from "@/lib/work-item-status";

// Ô "Công việc liên quan" của form sự kiện: chỉ việc CỦA TUẦN (owner 2026-10-27: "chỉ tìm công việc trong tuần đó thôi") —
// cùng danh sách tab Công việc tuần (có lịch / hạn trong tuần / sprint đang chạy / xong trong tuần), bỏ việc đã xong,
// lọc theo từ khoá (bỏ dấu, theo tên hoặc mã). THUẦN — test: picker.test.ts.

/** Bỏ dấu (kể cả đ → d), chữ thường, cắt khoảng trắng — để so từ khoá. */
function normalizeSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

export function weekTaskAsCalendarTask(task: WeekTask): CalendarTask {
  return {
    id: task.id,
    key: task.key,
    title: task.title,
    status: task.status as CalendarTask["status"],
    type: null,
    assignee: null,
    estimate: task.estimateMinutes == null ? null : task.estimateMinutes / 60,
    deadline: task.deadline,
    scheduledMinutes: task.spentMinutes + task.upcomingMinutes,
    spentMinutes: task.spentMinutes,
    upcomingMinutes: task.upcomingMinutes,
    checklist: task.checklist ? { done: task.checklist.done, total: task.checklist.total } : null,
    kind: task.kind,
    parent: task.parent ? { id: task.parent.id, key: task.parent.key, title: task.parent.title } : null,
  };
}

export function pickWeekTasks(tasks: readonly WeekTask[], query: string, limit: number): CalendarTask[] {
  const needle = normalizeSearch(query);
  return tasks
    .filter((t) => !isClosedStatus(t.status))
    .filter((t) => !needle || normalizeSearch(`${t.key} ${t.title} ${t.parent?.title ?? ""}`).includes(needle))
    .slice(0, limit)
    .map(weekTaskAsCalendarTask);
}
