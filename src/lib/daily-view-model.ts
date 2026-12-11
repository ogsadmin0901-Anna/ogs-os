// Tab "Daily" của space (OGS-20) — luật THUẦN (không db, không React): chọn việc, lọc theo Người phụ trách, sắp theo hạn, quá hạn,
// ô sửa trên dòng. Dùng chung trang daily/page.tsx (server) + bảng space-daily.tsx (client); test: daily-view-model.test.ts.
//  - Việc hiện: loại Story / User Story / Task / Bug (không Epic, không Subtask) — chưa xong, cộng việc chuyển sang Xong trong hôm nay
//    (ngày GMT+7). Việc Hủy coi như đã đóng → không hiện.
//  - Sắp: hạn gần nhất lên trước (hạn thật = "Hạn (ngày giờ)", không có thì ô Hạn (ngày) lúc 23:59 GMT+7 — effectiveDeadline);
//    việc không có hạn xếp cuối; cùng hạn / không hạn giữ thứ tự đầu vào (thứ tự Backlog — getWorkItems sắp backlogOrder).
//  - Lọc Người phụ trách: theo ô Người phụ trách (managerId) của CHÍNH việc — tham số URL ?manager= như Backlog (backlog-filter.ts).

import { NO_ASSIGNEE } from "@/lib/backlog-filter";
import { effectiveDeadline } from "@/lib/crm/customer-work-model";
import { isClosedStatus } from "@/lib/work-item-status";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Tên loại việc hiện ở Daily (so không phân biệt hoa thường). Epic / Subtask / Deal / loại khác → không hiện. */
export const DAILY_TYPE_NAMES: readonly string[] = ["story", "user story", "task", "bug"];

export function isDailyType(typeName: string | null | undefined): boolean {
  return !!typeName && DAILY_TYPE_NAMES.includes(typeName.trim().toLowerCase());
}

type DateLike = Date | string | null | undefined;

const toDate = (value: DateLike): Date | null => {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** 00:00 GMT+7 của ngày chứa `now` (thời điểm thật). */
export function vnDayStart(now: Date): Date {
  const shifted = now.getTime() + VN_OFFSET_MS;
  return new Date(shifted - (((shifted % DAY_MS) + DAY_MS) % DAY_MS) - VN_OFFSET_MS);
}

/** Thời điểm chuyển Xong nằm trong hôm nay (GMT+7) — không tính giờ tương lai. */
export function isDoneToday(doneAt: DateLike, now: Date): boolean {
  const at = toDate(doneAt);
  if (!at) return false;
  const start = vnDayStart(now).getTime();
  return at.getTime() >= start && at.getTime() < start + DAY_MS;
}

export interface DailyItemFacts {
  status: string;
  workItemType: { name: string } | null;
  deadline?: DateLike;
  deadlineAt?: DateLike;
  /** Lần chuyển Xong gần nhất (server tính: nhật ký trạng thái, không có thì lần sửa cuối) — chỉ cần với việc Xong. */
  doneAt?: DateLike;
}

/** Việc có hiện ở Daily không: đúng loại; chưa đóng, hoặc Xong trong hôm nay. */
export function isDailyVisible(item: DailyItemFacts, now: Date): boolean {
  if (!isDailyType(item.workItemType?.name)) return false;
  if (item.status === "DONE") return isDoneToday(item.doneAt, now);
  return !isClosedStatus(item.status);
}

/** Sắp theo hạn tăng dần, không hạn ở cuối; bằng nhau giữ thứ tự đầu vào (thứ tự Backlog). Không đổi mảng gốc. */
export function sortDailyItems<T extends Pick<DailyItemFacts, "deadline" | "deadlineAt">>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index, due: effectiveDeadline(item)?.getTime() ?? null }))
    .sort((a, b) => {
      if (a.due !== b.due) {
        if (a.due === null) return 1;
        if (b.due === null) return -1;
        return a.due - b.due;
      }
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/** Danh sách Daily: lọc việc hiện được rồi sắp theo hạn. */
export function selectDailyItems<T extends DailyItemFacts>(items: readonly T[], now: Date): T[] {
  return sortDailyItems(items.filter((item) => isDailyVisible(item, now)));
}

/** Lọc Người phụ trách: rỗng = không lọc; NO_ASSIGNEE = việc chưa chọn người phụ trách. */
export function matchesDailyManagers(item: { manager?: { id: string } | null }, managers: readonly string[]): boolean {
  if (managers.length === 0) return true;
  return managers.includes(item.manager?.id ?? NO_ASSIGNEE);
}

/** Quá hạn: chưa đóng (Xong / Hủy) và hạn thật đã qua. */
export function isDailyOverdue(item: Pick<DailyItemFacts, "status" | "deadline" | "deadlineAt">, now: Date): boolean {
  if (isClosedStatus(item.status)) return false;
  const due = effectiveDeadline(item);
  return !!due && due.getTime() < now.getTime();
}

/** Trạng thái trống của bảng: chưa có việc nào / lọc ra không còn việc / có việc. */
export function dailyEmptyState(total: number, shown: number): "empty" | "noMatch" | null {
  if (total === 0) return "empty";
  if (shown === 0) return "noMatch";
  return null;
}

/** Story point chọn nhanh (như Backlog) — giữ cả giá trị lẻ đang có của việc để ô không hiện sai. */
export const DAILY_POINT_VALUES: readonly number[] = [0, 1, 2, 3, 5, 8, 13];

export function dailyPointValues(current: number): number[] {
  return DAILY_POINT_VALUES.includes(current) ? [...DAILY_POINT_VALUES] : [...DAILY_POINT_VALUES, current].sort((a, b) => a - b);
}

/** Giới hạn ô Ước tính (giờ) — khớp NUMBER_MAX của validations là đủ chặn số vô lý; ở đây chặn ở 10 000 giờ. */
export const DAILY_ESTIMATE_MAX = 10_000;

/** Ô Ước tính (giờ) người nhập → giờ. "" → null (xoá); sai / âm / quá lớn → undefined (không lưu). Nhận dấu phẩy thập phân. */
export function parseEstimateInput(text: string): number | null | undefined {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > DAILY_ESTIMATE_MAX) return undefined;
  return Math.round(n * 100) / 100;
}
