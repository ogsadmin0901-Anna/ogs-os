// OGS-290 — khung danh sách việc của space (space-backlog.tsx: mục theo giai đoạn của space CRM / mục Việc chưa xếp) trên điện thoại
// (≤ 900px). THUẦN (không React) — test: backlog-mobile-model.test.ts.
// - Mặc định ẩn việc Xong / Huỷ; công tắc "Hiện việc đã xong / đã huỷ" hiện lại (cách OGS-277). Số "n việc" đầu nhóm đếm việc đang hiện.
// - Mỗi việc 1 dòng: tên (xuống dòng, không cắt) · người làm · hạn "dd/MM" (trễ hạn tô đỏ — luật trễ hạn như chip Trễ hạn).
// - Nhóm không còn việc nào đang hiện → thu còn 1 dòng (đầu nhóm); bấm đầu nhóm mở ra như cũ.
// Máy tính (> 900px) giữ nguyên.

import { isClosedStatus } from "@/lib/work-item-status";
import { deadlineYmd, matchesDue } from "@/lib/backlog-filter";

/** Ngưỡng điện thoại của app (cùng trang Việc của tôi — MY_WORK_MOBILE_QUERY). */
export const BACKLOG_MOBILE_QUERY = "(max-width: 900px)";

/** Việc đang hiện trên điện thoại: công tắc tắt → bỏ việc Xong / Huỷ. */
export function visibleOnMobile<T extends { status: string }>(list: readonly T[], showClosed: boolean): T[] {
  return showClosed ? [...list] : list.filter((s) => !isClosedStatus(s.status));
}

/**
 * Nhóm rỗng thu gọn còn 1 dòng (chỉ điện thoại): nhóm không có việc đang hiện, không đang mở ô tạo nhanh của nhóm, và người dùng chưa
 * bấm mở nhóm đó.
 */
export function foldEmptySection(opts: { mobile: boolean; shown: number; creatingHere: boolean; openedByUser: boolean }): boolean {
  return opts.mobile && opts.shown === 0 && !opts.creatingHere && !opts.openedByUser;
}

/** Hạn hiển thị trên dòng gọn: "dd/MM" (null = không có hạn) + trễ hạn (việc chưa đóng, hạn trước hôm nay giờ VN). */
export function mobileDue(item: { deadline: Date | string | null; status: string }, today: string): { label: string | null; overdue: boolean } {
  const ymd = deadlineYmd(item.deadline);
  if (!ymd) return { label: null, overdue: false };
  return { label: `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`, overdue: matchesDue(item, "overdue", today) };
}
