import type { Priority, WorkItemStatus } from "@prisma/client";
import {
  addDays,
  blockSpan,
  dayOfWeek,
  formatDayMonth,
  formatMinutes,
  VN_WEEKDAY_SHORT,
  type Ymd,
} from "@/lib/calendar-time";
import { formatHm } from "@/lib/calendar-task-metrics";
import type { MyWorkEntry, MyWorkNextBlock } from "@/lib/my-work-types";

// Câu chữ gọn cho dòng "Việc của tôi" — THUẦN, giờ VN (src/lib/calendar-time.ts) nên server / client ra cùng chữ.

const DAY_MS = 86_400_000;

/**
 * Lưới 1 dòng việc (dùng chung dòng thật + khung chờ loading.tsx): < md 2 cột (icon · nội dung xếp chồng) · md 3 cột
 * (icon · tên · trạng thái/ưu tiên/hạn; hàng 2 thời gian + lịch) · xl 7 cột icon · tên · thời gian · lịch · trạng thái
 * · ưu tiên · hạn.
 */
export const ROW_GRID =
  "grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 md:grid-cols-[16px_minmax(0,1fr)_auto] xl:grid-cols-[16px_minmax(0,1fr)_248px_176px_84px_16px_64px] xl:items-center xl:gap-x-4";

/** Từ ngưỡng này (đã làm / ước lượng) thanh thời gian chuyển hổ phách — sắp hết ước lượng. */
export const NEAR_ESTIMATE_RATIO = 0.85;

export const STATUS_LABEL: Record<WorkItemStatus, string> = {
  TODO: "Cần làm",
  IN_PROGRESS: "Đang làm",
  DONE: "Hoàn thành",
  IN_REVIEW: "Chờ duyệt",
  BLOCKED: "Bị chặn",
  CANCELLED: "Hủy",
};

/** Màu chip trạng thái (bản điện thoại — OGS-64). */
export const STATUS_CHIP: Record<WorkItemStatus, string> = {
  TODO: "bg-slate-100 text-slate-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  DONE: "bg-emerald-50 text-emerald-700",
  IN_REVIEW: "bg-violet-50 text-violet-700",
  BLOCKED: "bg-red-50 text-red-700",
  CANCELLED: "bg-slate-50 text-slate-500 line-through",
};

/** Cùng nhãn với dòng Discovery / Backlog (PriorityGlyph). */
export const PRIORITY_LABEL: Record<Priority, string> = {
  CRITICAL: "Khẩn cấp",
  HIGH: "Cao",
  MEDIUM: "Trung bình",
  LOW: "Thấp",
};

/** Thứ tự ưu tiên khi sắp xếp cột (Khẩn cấp trước) — bảng việc (OGS-74). */
export const PRIORITY_ORDER: Record<Priority, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const daysBetween = (from: Ymd, to: Ymd) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** "còn 2 ngày" · "hôm nay" · "quá hạn 3 ngày". */
export function deadlineRelative(deadline: Ymd, today: Ymd): string {
  const days = daysBetween(today, deadline);
  return days === 0 ? "hôm nay" : days > 0 ? `còn ${days} ngày` : `quá hạn ${-days} ngày`;
}

/** "Hôm nay" · "Ngày mai" · "Hôm qua" · "24/10". */
export function deadlineText(deadline: Ymd, today: Ymd): string {
  if (deadline === today) return "Hôm nay";
  if (deadline === addDays(today, 1)) return "Ngày mai";
  if (deadline === addDays(today, -1)) return "Hôm qua";
  return formatDayMonth(deadline);
}

/** Tooltip của hạn: "Hạn 24/10 · còn 2 ngày" / "Hạn 20/10 · quá hạn 2 ngày" (+ "của việc cha"). */
export function deadlineHint(entry: Pick<MyWorkEntry, "deadline" | "deadlineFromParent">, today: Ymd): string {
  if (!entry.deadline) return "Chưa có hạn";
  const owner = entry.deadlineFromParent ? " (của việc cha)" : "";
  return `Hạn ${formatDayMonth(entry.deadline)}${owner} · ${deadlineRelative(entry.deadline, today)}`;
}

/** Ngày của khối: "Hôm nay" · "Mai" · "T5" (≤ 6 ngày tới) · "T5 30/10". */
function blockDayText(day: Ymd, today: Ymd): string {
  if (day === today) return "Hôm nay";
  if (day === addDays(today, 1)) return "Mai";
  const weekday = VN_WEEKDAY_SHORT[dayOfWeek(day)];
  const ahead = daysBetween(today, day);
  return ahead > 0 && ahead <= 6 ? weekday : `${weekday} ${formatDayMonth(day)}`;
}

/** "T5 09:00–11:00" · "Đang diễn ra · đến 11:00" (khối đã bắt đầu). */
export function nextBlockText(block: MyWorkNextBlock, today: Ymd, now: number): string {
  const start = new Date(block.startAt);
  const end = new Date(block.endAt);
  const { day, startMin, endMin } = blockSpan(start, end);
  if (start.getTime() <= now) return `Đang diễn ra · đến ${formatMinutes(endMin)}`;
  return `${blockDayText(day, today)} ${formatMinutes(startMin)}–${formatMinutes(endMin)}`;
}

/** Ngày (VN) của khối — để mở đúng tuần trên Calendar. */
export const blockDay = (block: MyWorkNextBlock): Ymd => blockSpan(new Date(block.startAt), new Date(block.endAt)).day;

export type TimeTone = "normal" | "near" | "over";

/** Tình trạng thời gian so với ước lượng: vượt → đỏ, ≥ 85% → hổ phách. */
export function timeTone(entry: Pick<MyWorkEntry, "estimate" | "spentMinutes" | "overrunMinutes">): TimeTone {
  if (entry.overrunMinutes > 0) return "over";
  if (entry.estimate === null) return "normal";
  return entry.spentMinutes / (entry.estimate * 60) >= NEAR_ESTIMATE_RATIO ? "near" : "normal";
}

/** "Ước lượng 8h · Đã làm 3h · Còn 5h" — câu đầy đủ cho trình đọc màn hình / tooltip. */
export function timeSummary(entry: MyWorkEntry): string {
  const estimate = entry.estimate === null ? "Chưa ước lượng" : `Ước lượng ${formatHm(entry.estimate * 60)}`;
  const parts = [estimate, `Đã làm ${formatHm(entry.spentMinutes)}`];
  if (entry.overrunMinutes > 0) parts.push(`Vượt ${formatHm(entry.overrunMinutes)}`);
  else if (entry.remainingMinutes !== null) parts.push(`Còn ${formatHm(entry.remainingMinutes)}`);
  if (entry.upcomingMinutes > 0) parts.push(`Sắp tới ${formatHm(entry.upcomingMinutes)}`);
  return parts.join(" · ");
}
