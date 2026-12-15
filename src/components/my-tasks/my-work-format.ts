import type { Priority, WorkItemStatus } from "@prisma/client";
import { addDays, blockSpan, dayOfWeek, formatDayMonth, formatMinutes, type Ymd, weekdayShort } from "@/lib/calendar-time";
import { formatHm } from "@/lib/calendar-task-metrics";
import type { MyWorkEntry, MyWorkNextBlock } from "@/lib/my-work-types";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";
import { withDueTime } from "@/lib/work-item-deadline-model";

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

export const STATUS_LABEL = (t: Translate): Record<WorkItemStatus, string> => ({
  TODO: t("canLam"),
  IN_PROGRESS: t("dangLam"),
  DONE: t("hoanThanh"),
  IN_REVIEW: t("choDuyet"),
  BLOCKED: t("biChan"),
  CANCELLED: t("huy"),
});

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
export const PRIORITY_LABEL = (t: Translate): Record<Priority, string> => ({
  CRITICAL: t("khanCap"),
  HIGH: t("cao"),
  MEDIUM: t("trungBinh"),
  LOW: t("thap"),
});

/** Thứ tự ưu tiên khi sắp xếp cột (Khẩn cấp trước) — bảng việc (OGS-74). */
export const PRIORITY_ORDER: Record<Priority, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const daysBetween = (from: Ymd, to: Ymd) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** "còn 2 ngày" · "hôm nay" · "quá hạn 3 ngày". */
export function deadlineRelative(t: Translate, deadline: Ymd, today: Ymd): string {
  const days = daysBetween(today, deadline);
  return days === 0 ? t("homNay") : days > 0 ? t("conNgay", { days }) : t("quaHanNgay", { value: -days });
}

/** "Hôm nay" · "Ngày mai" · "Hôm qua" · "24/10" — có giờ hạn (OGS-152) thì thêm " 14:00". */
export function deadlineText(t: Translate, deadline: Ymd, today: Ymd, locale: AppLocale, time?: string | null): string {
  if (deadline === today) return withDueTime(t("homNay2"), time);
  if (deadline === addDays(today, 1)) return withDueTime(t("ngayMai"), time);
  if (deadline === addDays(today, -1)) return withDueTime(t("homQua"), time);
  return withDueTime(formatDayMonth(deadline, locale), time);
}

/** Tooltip của hạn: "Hạn 24/10 · còn 2 ngày" / "Hạn 20/10 · quá hạn 2 ngày" (+ "của việc cha"). */
export function deadlineHint(
  t: Translate,
  entry: Pick<MyWorkEntry, "deadline" | "deadlineFromParent" | "deadlineTime">,
  today: Ymd,
  locale: AppLocale,
): string {
  if (!entry.deadline) return t("chuaCoHan");
  const owner = entry.deadlineFromParent ? t("cuaViecCha") : "";
  return t("han", { value: withDueTime(formatDayMonth(entry.deadline, locale), entry.deadlineTime), owner, value2: deadlineRelative(t, entry.deadline, today) });
}

/** Ngày của khối: "Hôm nay" · "Mai" · "T5" (≤ 6 ngày tới) · "T5 30/10". */
function blockDayText(t: Translate, day: Ymd, today: Ymd, locale: AppLocale): string {
  if (day === today) return t("homNay2");
  if (day === addDays(today, 1)) return t("mai");
  const weekday = weekdayShort(dayOfWeek(day), locale);
  const ahead = daysBetween(today, day);
  return ahead > 0 && ahead <= 6 ? weekday : `${weekday} ${formatDayMonth(day, locale)}`;
}

/** "T5 09:00–11:00" · "Đang diễn ra · đến 11:00" (khối đã bắt đầu). */
export function nextBlockText(t: Translate, block: MyWorkNextBlock, today: Ymd, now: number, locale: AppLocale): string {
  const start = new Date(block.startAt);
  const end = new Date(block.endAt);
  const { day, startMin, endMin } = blockSpan(start, end);
  if (start.getTime() <= now) return t("dangDienRaDen", { value: formatMinutes(endMin) });
  return `${blockDayText(t, day, today, locale)} ${formatMinutes(startMin)}–${formatMinutes(endMin)}`;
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
export function timeSummary(t: Translate, entry: MyWorkEntry): string {
  const estimate = entry.estimate === null ? t("chuaUocLuong") : t("uocLuong", { value: formatHm(entry.estimate * 60) });
  const parts = [estimate, t("daLam", { value: formatHm(entry.spentMinutes) })];
  if (entry.overrunMinutes > 0) parts.push(t("vuot", { value: formatHm(entry.overrunMinutes) }));
  else if (entry.remainingMinutes !== null) parts.push(t("con", { value: formatHm(entry.remainingMinutes) }));
  if (entry.upcomingMinutes > 0) parts.push(t("sapToi", { value: formatHm(entry.upcomingMinutes) }));
  return parts.join(" · ");
}
