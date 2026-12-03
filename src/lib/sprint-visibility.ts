// Trang Sprints (owner 2026-11-05): sprint đã xong chỉ hiện nếu kết thúc trong RECENT_COMPLETED_DAYS ngày gần đây; sprint đang
// chạy / sắp tới luôn hiện. Sprint đã xong cũ hơn bật lại ở "Tùy chọn → Hiện cả sprint đã xong". THUẦN (test cùng tên).

import { addDays, vnYmd, type Ymd } from "@/lib/calendar-time";
import { sprintYmd } from "@/lib/sprint-naming";

export const RECENT_COMPLETED_DAYS = 7;

export interface SprintVisibilityInput {
  status: string;
  endDate: Date | string | null;
  /** Lúc sửa gần nhất (≈ lúc hoàn thành) — dùng khi sprint không có ngày kết thúc. */
  updatedAt?: Date | string | null;
}

/** Ngày kết thúc dùng để xét "gần đây": ngày kết thúc kế hoạch, không có thì ngày sửa gần nhất (giờ VN). */
function finishedOn(sprint: SprintVisibilityInput): Ymd | null {
  const end = sprintYmd(sprint.endDate);
  if (end) return end;
  if (!sprint.updatedAt) return null;
  const at = sprint.updatedAt instanceof Date ? sprint.updatedAt : new Date(sprint.updatedAt);
  return Number.isNaN(at.getTime()) ? null : vnYmd(at);
}

/** Hiện mặc định: chưa xong (đang chạy / sắp tới), hoặc đã xong và kết thúc từ (hôm nay − 7 ngày) trở đi. */
export function isSprintShownByDefault(sprint: SprintVisibilityInput, today: Ymd): boolean {
  if (sprint.status !== "COMPLETED") return true;
  const end = finishedOn(sprint);
  return end === null || end >= addDays(today, -RECENT_COMPLETED_DAYS);
}
