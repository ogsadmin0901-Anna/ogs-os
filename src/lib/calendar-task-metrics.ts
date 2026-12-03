// Số liệu thời gian + checklist của 1 việc trên Calendar — THUẦN (không DB), client import được.
//  - Ước lượng  = estimate (giờ) của việc / subtask (≤ 0 hoặc trống = chưa ước lượng).
//  - Đã làm     = tổng thời lượng các khối ĐÃ diễn ra (khối đang diễn ra tính tới hiện tại) — mọi tuần, mọi người.
//  - Sắp tới    = phần còn lại của các khối chưa diễn ra (Đã làm + Sắp tới = tổng đã xếp lịch).
//  - Còn lại    = Ước lượng − Đã làm; âm → "Vượt …" (đỏ); chưa ước lượng → "—".
// Server cộng giây theo SQL (src/lib/time-block-task-minutes.ts) rồi đổi ra phút bằng `secondsToMinutes`.

export interface TaskTimeMetrics {
  /** Phút ước lượng — null = chưa ước lượng. */
  estimateMinutes: number | null;
  spentMinutes: number;
  upcomingMinutes: number;
  /** Ước lượng − Đã làm (âm = vượt) — null khi chưa ước lượng. */
  remainingMinutes: number | null;
  /** Đã làm / Ước lượng, kẹp 0…1 (thanh tiến độ) — null khi chưa ước lượng. */
  progress: number | null;
  /** Đã làm vượt ước lượng. */
  overrun: boolean;
}

/** Checklist của việc (= các subtask): đã xong / tổng. */
export interface ChecklistCount {
  done: number;
  total: number;
}

/** Giờ (Float trong DB) → phút; ≤ 0 / không hợp lệ / trống = chưa ước lượng. */
export function hoursToMinutes(hours: number | null | undefined): number | null {
  if (hours === null || hours === undefined || !Number.isFinite(hours) || hours <= 0) return null;
  return Math.round(hours * 60);
}

/** Phần đã qua / chưa tới (giây) của 1 khối tại `now` — khối đang diễn ra chia đôi tại `now`. */
export function splitBlockSeconds(startAt: Date, endAt: Date, now: Date): { spentSeconds: number; upcomingSeconds: number } {
  const start = startAt.getTime();
  const end = Math.max(start, endAt.getTime());
  const pivot = Math.min(Math.max(now.getTime(), start), end);
  return { spentSeconds: (pivot - start) / 1000, upcomingSeconds: (end - pivot) / 1000 };
}

/**
 * Giây đã qua + tổng giây → phút nguyên: Đã làm làm tròn XUỐNG (khối đang diễn ra chưa tròn phút chưa tính),
 * Sắp tới = tổng (làm tròn) − Đã làm → hai số luôn cộng lại đúng tổng đã xếp.
 */
export function secondsToMinutes(spentSeconds: number, totalSeconds: number): { spentMinutes: number; upcomingMinutes: number } {
  const total = Math.max(0, Math.round(totalSeconds / 60));
  const spent = Math.min(total, Math.max(0, Math.floor(spentSeconds / 60)));
  return { spentMinutes: spent, upcomingMinutes: total - spent };
}

export function taskTimeMetrics(input: {
  estimateHours: number | null | undefined;
  spentMinutes: number;
  upcomingMinutes: number;
}): TaskTimeMetrics {
  const estimateMinutes = hoursToMinutes(input.estimateHours);
  const spentMinutes = Math.max(0, Math.round(input.spentMinutes));
  const upcomingMinutes = Math.max(0, Math.round(input.upcomingMinutes));
  if (estimateMinutes === null) {
    return { estimateMinutes, spentMinutes, upcomingMinutes, remainingMinutes: null, progress: null, overrun: false };
  }
  const remainingMinutes = estimateMinutes - spentMinutes;
  return {
    estimateMinutes,
    spentMinutes,
    upcomingMinutes,
    remainingMinutes,
    progress: Math.min(1, spentMinutes / estimateMinutes),
    overrun: remainingMinutes < 0,
  };
}

/** Thời lượng gọn: "3h 30m" · "8h" · "45m" · "0h". */
export function formatHm(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return m === 0 ? "0h" : `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "Còn 2h" · "Vượt 1h 30m" · "Còn —" (chưa ước lượng). */
export function remainingText(metrics: Pick<TaskTimeMetrics, "remainingMinutes">): string {
  const remaining = metrics.remainingMinutes;
  if (remaining === null) return "Còn —";
  return remaining < 0 ? `Vượt ${formatHm(-remaining)}` : `Còn ${formatHm(remaining)}`;
}

/** Đếm checklist từ danh sách trạng thái subtask. */
export function countChecklist(statuses: readonly string[]): ChecklistCount {
  return { done: statuses.filter((status) => status === "DONE").length, total: statuses.length };
}

/** Tỉ lệ checklist đã xong (0…1) — null khi không có mục nào. */
export function checklistRatio(count: ChecklistCount | null | undefined): number | null {
  if (!count || count.total === 0) return null;
  return count.done / count.total;
}
