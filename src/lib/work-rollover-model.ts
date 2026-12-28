import { addDays, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";

// OGS-312 — "Ngày làm" (cột startDate của việc / việc con) tách khỏi Deadline + TỰ DỜI việc chưa xong sang ngày mới. THUẦN (client + server),
// test: work-rollover-model.test.ts. Lớp DB: work-rollover.ts (câu UPDATE). Luật (spec mục 2 / 4 / 5 / 12):
//  - Mỗi ngày mới (giờ VN), lần quét nền đầu tiên (work-item-reminder.ts) dời Ngày làm < hôm nay về hôm nay và +1 số lần dời. Deadline giữ
//    nguyên → số trễ hạn (CEO, cây việc Khách, bản điện thoại — đều tính theo Deadline) không đổi. Không ghi Lịch sử, không đụng updatedAt.
//  - Chỉ dời việc chưa Hoàn thành / Hủy, KHÔNG dời Epic (gồm Mốc — Mốc là Epic của dự án), Deal, việc gốc của việc lặp (dời thì kỳ sau lệch
//    khoảng cách tới hạn), việc chưa "Quyết định làm" (Discovery). Việc đã lưu trữ / đang chờ người khác vẫn dời. Việc con chưa xong: luôn dời.
//  - Số lần dời chỉ tăng (người tự sửa Ngày làm không tính, không reset). Nhãn "dời N lần" chỉ hiện khi N ≥ 1.
//  - Chưa có lần quét nào trong ngày → màn hình tự coi Ngày làm cũ (< hôm nay) của việc chưa xong là hôm nay (effectiveWorkDate).
//  - Nhóm theo ngày của Tập trung (workDayGroup): Quá hạn chỉ theo Deadline · Hôm nay = Ngày làm hôm nay HOẶC Deadline hôm nay · Sắp đến hạn /
//    Để sau xét theo Ngày làm (chưa có Ngày làm → theo Deadline).

/** Loại việc không bao giờ tự dời (tên loại theo space — khớp EPIC_TYPE_NAME của lib/epic-type.ts và DEAL_TYPE_NAME). */
export const ROLLOVER_SKIP_TYPE_NAMES: readonly string[] = ["Epic", "Deal"];

/** Sắp đến hạn = từ ngày mai tới hết ngày thứ 7 sau hôm nay (như OGS-310). */
export const WORK_DAY_UPCOMING_DAYS = 7;

export interface RolloverItemFacts {
  /** Tên loại việc — null = chưa có loại (coi như việc thường). */
  typeName: string | null;
  status: string;
  startDate: Ymd | null;
  /** Việc là việc gốc của việc lặp (có quy tắc lặp — task_recurrence). */
  isRecurrenceOrigin: boolean;
  /** Discovery: "ACCEPTED" = đã quyết định làm. */
  intake: string;
}

/** Việc (work item) có bị lần quét `today` dời Ngày làm không — khớp điều kiện của câu UPDATE trong work-rollover.ts. */
export function rollsOverItem(item: RolloverItemFacts, today: Ymd): boolean {
  if (!item.startDate || item.startDate >= today) return false;
  if (isClosedStatus(item.status)) return false;
  if (item.typeName !== null && ROLLOVER_SKIP_TYPE_NAMES.includes(item.typeName)) return false;
  if (item.isRecurrenceOrigin) return false;
  return item.intake === "ACCEPTED";
}

/** Việc con có bị dời không: chưa xong + Ngày làm đã qua (việc con không có loại / lặp riêng). */
export function rollsOverSubtask(sub: { status: string; startDate: Ymd | null }, today: Ymd): boolean {
  return !!sub.startDate && sub.startDate < today && !isClosedStatus(sub.status);
}

/** Kết quả 1 lần dời (trong cùng ngày gọi lại → không đổi gì nữa). */
export function rolledOver<T extends { startDate: Ymd | null; rolloverCount: number }>(row: T, today: Ymd): T {
  return { ...row, startDate: today, rolloverCount: row.rolloverCount + 1 };
}

/**
 * Ngày làm dùng để xếp nhóm: việc chưa xong có Ngày làm cũ (< hôm nay — lần quét hôm nay chưa chạy) → hôm nay. Việc đã đóng / chưa có Ngày
 * làm → giữ nguyên.
 */
export function effectiveWorkDate(entry: { startDate?: Ymd | null; status: string }, today: Ymd): Ymd | null {
  const start = entry.startDate ?? null;
  if (!start || isClosedStatus(entry.status)) return start;
  return start < today ? today : start;
}

export type WorkDayGroup = "overdue" | "today" | "upcoming" | "later";

/**
 * Nhóm theo ngày của 1 việc CHƯA XONG (nơi gọi đã xét "Chờ người khác" trước — OGS-310 / OGS-311). Việc đã đóng → null.
 * `deadline` = hạn dùng để xếp nhóm (việc con chưa đặt hạn mượn hạn việc cha — như mọi màn Việc của tôi).
 */
export function workDayGroup(
  entry: { deadline: Ymd | null; startDate?: Ymd | null; status: string },
  today: Ymd,
  upcomingDays: number = WORK_DAY_UPCOMING_DAYS,
): WorkDayGroup | null {
  if (isClosedStatus(entry.status)) return null;
  const deadline = entry.deadline;
  if (deadline && deadline < today) return "overdue";
  const workDate = effectiveWorkDate(entry, today);
  if (workDate === today || deadline === today) return "today";
  const ref = workDate ?? deadline;
  if (!ref) return "later";
  return ref <= addDays(today, upcomingDays) ? "upcoming" : "later";
}

/** Số hiện ở nhãn "dời N lần" — null = không hiện (0 / thiếu / dữ liệu lạ). */
export function rolloverBadgeCount(count: number | null | undefined): number | null {
  return typeof count === "number" && Number.isFinite(count) && count >= 1 ? Math.floor(count) : null;
}
