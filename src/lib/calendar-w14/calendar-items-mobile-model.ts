import type { MyWorkEntry } from "@/lib/my-work-types";
import { buildMobileList, type MobileChip, type MobileListResult, type MobileStatus } from "@/lib/my-work-mobile-model";
import { monthKeyOf, monthRange, type DayRange } from "./calendar-w14-model";

// OGS-280 — Lịch > Việc trên điện thoại (≤ 900px, /calendar?view=items). THUẦN (test: calendar-items-mobile-model.test.ts).
//  - Nguồn giữ như cũ: việc có hạn trong tháng đang xem, theo phạm vi + PIC (filterTasks của trang Lịch) — hàm này chỉ lọc tiếp.
//  - Dùng lại luật Việc của tôi điện thoại (OGS-278, src/lib/my-work-mobile-model.ts): chip Hôm nay · Trễ hạn · Tất cả (+ Chờ tôi duyệt
//    là danh sách riêng), Trạng thái mặc định "Chưa xong" (ẩn Xong / Huỷ / Lưu trữ), ô tìm, thứ tự trễ → hôm nay → sắp tới.
//  - Không có lọc Ưu tiên / Không gian / Dự án ở màn này. Chip Trễ hạn chỉ tính việc trễ trong tháng đang xem (nguồn theo tháng).

/** Danh sách + số đếm chip cho Lịch > Việc trên điện thoại. `tasks` = việc đã lọc theo tháng / PIC. */
export function buildCalendarItemsList(
  tasks: readonly MyWorkEntry[],
  opts: { chip: MobileChip; status: MobileStatus; search: string; now: Date },
): MobileListResult<MyWorkEntry> {
  return buildMobileList(tasks, {
    chip: opts.chip,
    filters: { status: opts.status, project: null },
    facets: { priorities: [], workspace: null },
    search: opts.search,
    now: opts.now,
  });
}

/**
 * Chip "khoảng đang xem" của hàng bộ lọc đang bật: tháng hiện tại (mặc định) → không có chip; tháng khác → chip tháng; Từ / Đến sửa tay
 * ở tab khác (không trọn 1 tháng) → chip khoảng. Gỡ chip = về tháng hiện tại.
 */
export function calendarRangeChip(range: DayRange, today: string): { kind: "month"; month: string } | { kind: "range"; range: DayRange } | null {
  const whole = monthRange(range.from);
  if (whole.from !== range.from || whole.to !== range.to) return { kind: "range", range };
  const month = monthKeyOf(range.from);
  return month === monthKeyOf(today) ? null : { kind: "month", month };
}
