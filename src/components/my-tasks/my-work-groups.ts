import type { Priority } from "@prisma/client";
import { addDays, calendarWeekStart, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";

// Nhóm theo hạn của "Việc của tôi" — THUẦN (không React), dùng ở client: Quá hạn / Hôm nay / Tuần này / Sau đó / Chưa có hạn
// (hạn của subtask chưa đặt = hạn việc cha; hạn là NGÀY theo giờ VN). Thẻ đếm + bộ lọc: my-work-cards-model.ts.

export type DeadlineBucket = "overdue" | "today" | "week" | "later" | "none";

export type SectionTone = "danger" | "warning" | "info" | "neutral" | "muted";

export const DEADLINE_BUCKETS: ReadonlyArray<{ id: DeadlineBucket; label: string; tone: SectionTone }> = [
  { id: "overdue", label: "Quá hạn", tone: "danger" },
  { id: "today", label: "Hôm nay", tone: "warning" },
  { id: "week", label: "Tuần này", tone: "info" },
  { id: "later", label: "Sau đó", tone: "neutral" },
  { id: "none", label: "Chưa có hạn", tone: "muted" },
];

const PRIORITY_RANK: Record<Priority, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const collator = new Intl.Collator("vi", { sensitivity: "base", numeric: true });

/** Chủ nhật cuối tuần (T2 → CN) chứa `today`. */
export const weekEndOf = (today: Ymd): Ymd => addDays(calendarWeekStart(today), 6);

export function deadlineBucket(deadline: Ymd | null, today: Ymd): DeadlineBucket {
  if (!deadline) return "none";
  if (deadline < today) return "overdue";
  if (deadline === today) return "today";
  return deadline <= weekEndOf(today) ? "week" : "later";
}

/** Hạn sớm trước (chưa có hạn cuối) → ưu tiên cao trước → mã / tên (mã chỉ để xếp ổn định, không hiện). */
export function compareEntries(a: MyWorkEntry, b: MyWorkEntry): number {
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (byPriority !== 0) return byPriority;
  return collator.compare(a.key ?? a.title, b.key ?? b.title) || a.id.localeCompare(b.id);
}
