import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";

// Luật dùng chung của danh sách việc trên điện thoại — THUẦN (test: my-work-mobile-model.test.ts).
// OGS-278 dựng màn "Việc của tôi" riêng cho điện thoại (hàng chip Hôm nay · Trễ hạn · Chờ tôi duyệt · Tất cả · Focus · AI cần tôi + tấm Lọc
// kéo lên). OGS-351: bỏ màn đó — điện thoại dùng chung trang Công việc V3 với máy tính (2 tab Công việc · Hộp xử lý, 4 thẻ số, bảng cuộn
// ngang, khối Bộ lọc ẩn / hiện). Ở đây chỉ còn ngưỡng "điện thoại" và thứ tự hạn (khối FIN / Client / People / OS dùng).

/** Ngưỡng "điện thoại" của trang Công việc (≤ 900px, gồm máy tính bảng dọc) — Việc của tôi và Lịch > Việc (OGS-280) dùng chung. */
export const MY_WORK_MOBILE_QUERY = "(max-width: 900px)";

/** Nhóm theo hạn để xếp: 0 trễ (hạn trước hôm nay) · 1 hôm nay · 2 sắp tới · 3 không hạn. */
export function dueBucket(entry: Pick<MyWorkEntry, "deadline">, today: Ymd): 0 | 1 | 2 | 3 {
  if (!entry.deadline) return 3;
  if (entry.deadline < today) return 0;
  return entry.deadline === today ? 1 : 2;
}

const PRIORITY_RANK: Readonly<Record<MyWorkEntry["priority"], number>> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/** So 2 việc: trễ → hôm nay → sắp tới (hạn gần trước) → không hạn; cùng ngày: có giờ trước (giờ sớm trước), rồi ưu tiên cao trước. */
export function compareMobileEntries(
  a: Pick<MyWorkEntry, "deadline" | "deadlineTime" | "priority" | "title">,
  b: Pick<MyWorkEntry, "deadline" | "deadlineTime" | "priority" | "title">,
  today: Ymd,
): number {
  const bucket = dueBucket(a, today) - dueBucket(b, today);
  if (bucket !== 0) return bucket;
  if (a.deadline !== b.deadline) return (a.deadline ?? "") < (b.deadline ?? "") ? -1 : 1;
  if (a.deadlineTime !== b.deadlineTime) {
    if (!a.deadlineTime) return 1;
    if (!b.deadlineTime) return -1;
    return a.deadlineTime < b.deadlineTime ? -1 : 1;
  }
  const priority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (priority !== 0) return priority;
  return a.title.localeCompare(b.title, "vi");
}
