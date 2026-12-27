import { addDays, vnYmd, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { closedDayOf } from "@/lib/my-work-plan-model";
import { compareMobileEntries } from "@/lib/my-work-mobile-model";
import { waitingGroupOf, type WaitingGroup } from "@/lib/work-waiting-model";

// OGS-310 — chế độ "Focus" (Daily Focus) của Việc của tôi. THUẦN (client dùng), test: my-work-focus-model.test.ts. Luật (spec mục 6):
//  - Lấy việc: Người làm là người xem · chưa đóng (chưa Hoàn thành / Hủy) · người xem chưa lưu trữ (OGS-270 — việc đã lưu trữ chỉ ở ô Đã lưu
//    trữ). Việc mình tạo giao người khác KHÔNG vào.
//  - Gán nhóm (xét từ trên xuống, khớp quy tắc đầu tiên thì dừng — mỗi việc đúng 1 nhóm); "hôm nay" = ngày giờ VN, hạn là NGÀY
//    (subtask chưa đặt hạn mượn hạn việc cha — như mọi màn Việc của tôi):
//      Đang chờ người khác (Waiting for, OGS-311) đã tới ngày follow-up → Hôm nay (luật chung của work-waiting-model.ts) ·
//      đang chờ người khác (chưa tới follow-up / không có ngày) → Chờ người khác · hạn trước hôm nay → Quá hạn · hạn hôm nay → Hôm nay ·
//      hạn từ mai tới hôm nay + 7 → Sắp đến hạn · không hạn / hạn sau 7 ngày → Backlog.
//  - Thứ tự hiện: Hôm nay · Quá hạn · Chờ người khác · Sắp đến hạn · Backlog. Nhóm trống ẩn, riêng Hôm nay luôn hiện.
//  - Đã xong hôm nay: Người làm là người xem, Hoàn thành (DONE — Hủy không tính) trong hôm nay (ngày hoàn thành giờ VN).
//  - Waiting for (OGS-311): đọc qua `waitingOf`; mặc định `waitingGroupOf` của src/lib/work-waiting-model.ts (trường `waiting` của việc).

export type FocusGroup = "today" | "overdue" | "waiting" | "upcoming" | "backlog";

/** Thứ tự hiện nhóm (spec mục 7). */
export const FOCUS_GROUPS: readonly FocusGroup[] = ["today", "overdue", "waiting", "upcoming", "backlog"];

/** Sắp đến hạn = từ ngày mai tới hết ngày thứ 7 sau hôm nay. */
export const FOCUS_UPCOMING_DAYS = 7;

export type FocusEntry = Pick<MyWorkEntry, "status" | "deadline" | "deadlineTime" | "priority" | "title" | "archived" | "closedAt" | "assignee" | "waiting">;

/** Cách đọc trạng thái chờ của 1 việc: "followUp" (tới ngày follow-up) · "waiting" (đang chờ) · null (không chờ). */
export type FocusWaitingOf<E> = (entry: E, today: Ymd) => WaitingGroup | null;

/** Việc của người xem (Người làm = người xem), chưa lưu trữ. */
export const isMyFocusEntry = (entry: Pick<FocusEntry, "assignee" | "archived">, viewerId: string | null | undefined): boolean =>
  !!viewerId && entry.assignee?.id === viewerId && entry.archived !== true;

/**
 * Nhóm Focus của 1 việc (đã là việc của người xem). Việc đã đóng → null (không vào nhóm nào). `today` = ngày giờ VN.
 */
export function focusGroupOf<E extends FocusEntry>(entry: E, today: Ymd, waitingOf: FocusWaitingOf<E> = waitingGroupOf): FocusGroup | null {
  if (isClosedStatus(entry.status)) return null;
  const waiting = waitingOf(entry, today);
  if (waiting === "followUp") return "today";
  if (waiting === "waiting") return "waiting";
  const deadline = entry.deadline;
  if (!deadline) return "backlog";
  if (deadline < today) return "overdue";
  if (deadline === today) return "today";
  return deadline <= addDays(today, FOCUS_UPCOMING_DAYS) ? "upcoming" : "backlog";
}

/** Đã xong hôm nay: Hoàn thành (không gồm Hủy), ngày hoàn thành = hôm nay (giờ VN). */
export const isDoneToday = (entry: Pick<FocusEntry, "status" | "closedAt">, today: Ymd): boolean =>
  entry.status === "DONE" && closedDayOf(entry) === today;

export type FocusCounts = Readonly<Record<FocusGroup, number>>;

export interface FocusResult<E> {
  /** Việc của từng nhóm, đã xếp (hạn sớm trước → có giờ trước → ưu tiên cao trước → tên). */
  groups: Readonly<Record<FocusGroup, E[]>>;
  counts: FocusCounts;
  /** Tổng việc mở của người xem (= tổng các nhóm). 0 → "Bạn không còn việc mở". */
  openTotal: number;
  /** Đã xong hôm nay — mới xong trước. */
  doneToday: E[];
}

/** Chia việc của người xem vào 5 nhóm + danh sách Đã xong hôm nay. */
export function buildFocus<E extends FocusEntry>(
  entries: readonly E[],
  opts: { viewerId: string | null | undefined; now: Date; waitingOf?: FocusWaitingOf<E> },
): FocusResult<E> {
  const today = vnYmd(opts.now);
  const groups: Record<FocusGroup, E[]> = { today: [], overdue: [], waiting: [], upcoming: [], backlog: [] };
  const doneToday: E[] = [];
  for (const entry of entries) {
    if (!isMyFocusEntry(entry, opts.viewerId)) continue;
    const group = focusGroupOf(entry, today, opts.waitingOf);
    if (group) groups[group].push(entry);
    else if (isDoneToday(entry, today)) doneToday.push(entry);
  }
  for (const id of FOCUS_GROUPS) groups[id].sort((a, b) => compareMobileEntries(a, b, today));
  doneToday.sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
  const counts: FocusCounts = {
    today: groups.today.length,
    overdue: groups.overdue.length,
    waiting: groups.waiting.length,
    upcoming: groups.upcoming.length,
    backlog: groups.backlog.length,
  };
  const openTotal = FOCUS_GROUPS.reduce((sum, id) => sum + counts[id], 0);
  return { groups, counts, openTotal, doneToday };
}

/** Nhóm được hiện, đúng thứ tự: Hôm nay luôn hiện; nhóm khác trống thì ẩn. */
export const visibleFocusGroups = (counts: FocusCounts): FocusGroup[] => FOCUS_GROUPS.filter((id) => id === "today" || counts[id] > 0);

/** Gợi ý khi Hôm nay trống mà vẫn còn việc mở (thay cho "0 việc"). null = không cần gợi ý. */
export function focusTodayHint(result: Pick<FocusResult<unknown>, "counts" | "openTotal">): { overdue: number; backlog: number } | null {
  if (result.counts.today > 0 || result.openTotal === 0) return null;
  return { overdue: result.counts.overdue, backlog: result.counts.backlog };
}
