import type { WorkItemStatus } from "@prisma/client";
import { isClosedStatus, WORK_ITEM_STATUSES } from "@/lib/work-item-status";
import { addDays, type Ymd } from "@/lib/calendar-time";
import { isMyWorkScope, type MyWorkEntry, type MyWorkNamed, type MyWorkScope } from "@/lib/my-work-types";
import { DEADLINE_BUCKET_IDS, compareEntries, deadlineBucket, type DeadlineBucket } from "./my-work-groups";
import type { Translate } from "@/i18n/translate";

// Thẻ đếm + bộ lọc của tab My Tasks (OGS-56) — THUẦN, có test (my-work-cards-model.test.ts).
//  - Hôm nay: việc chưa Hoàn thành, hạn = hôm nay theo giờ VN (`today` từ vnToday — @/lib/calendar-time).
//  - Quá hạn: việc chưa Hoàn thành, hạn trước hôm nay. Việc chưa có hạn không vào 2 nhóm này.
//  - OGS-179: thẻ "Chờ tôi duyệt" bỏ — việc chờ tôi duyệt chỉ ở nút "Chờ tôi duyệt" (src/components/approvals).
// 1 việc có thể ở nhiều thẻ; danh sách và tổng chỉ tính mỗi việc 1 lần.

export type MyWorkCard = "today" | "overdue";

export const MY_WORK_CARDS = (t: Translate): ReadonlyArray<{ id: MyWorkCard; label: string }> => ([
  { id: "today", label: t("homNay") },
  { id: "overdue", label: t("quaHan") },
]);

/** Khoá không trùng của 1 dòng (work item và subtask có thể trùng id ở 2 bảng). */
export const entryKey = (entry: MyWorkEntry): string => `${entry.kind}:${entry.id}`;

/** Bỏ dòng trùng (giữ dòng đầu). */
export function uniqueEntries(entries: readonly MyWorkEntry[]): MyWorkEntry[] {
  const byKey = new Map<string, MyWorkEntry>();
  for (const entry of entries) {
    const key = entryKey(entry);
    if (!byKey.has(key)) byKey.set(key, entry);
  }
  return [...byKey.values()];
}

/** Các thẻ 1 việc thuộc về. */
export function entryCards(entry: MyWorkEntry, today: Ymd): MyWorkCard[] {
  const cards: MyWorkCard[] = [];
  if (!isClosedStatus(entry.status)) {
    const bucket = deadlineBucket(entry.deadline, today);
    if (bucket === "today") cards.push("today");
    if (bucket === "overdue") cards.push("overdue");
  }
  return cards;
}

export interface MyWorkCardCounts {
  today: number;
  overdue: number;
  /** Số việc thuộc ít nhất 1 thẻ — mỗi việc 1 lần. */
  total: number;
}

export function cardCounts(entries: readonly MyWorkEntry[], today: Ymd): MyWorkCardCounts {
  const counts: MyWorkCardCounts = { today: 0, overdue: 0, total: 0 };
  for (const entry of uniqueEntries(entries)) {
    const cards = entryCards(entry, today);
    for (const card of cards) counts[card] += 1;
    if (cards.length > 0) counts.total += 1;
  }
  return counts;
}

// ---------- Bộ lọc ----------

export type DeadlineFilter = "all" | DeadlineBucket;
/** Lọc dự án / khách hàng: "all" = mọi, NONE = việc không có, còn lại = id. */
export const NONE = "none";
export const ALL = "all";

export interface MyWorkFilters {
  deadline: DeadlineFilter;
  project: string;
  customer: string;
  status: "all" | WorkItemStatus;
}

export const DEFAULT_FILTERS: MyWorkFilters = { deadline: ALL, project: ALL, customer: ALL, status: ALL };

const STATUSES: readonly WorkItemStatus[] = WORK_ITEM_STATUSES;
const ID_MAX = 40;

const isIdFilter = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= ID_MAX;

export function isFiltered(filters: MyWorkFilters): boolean {
  return filters.deadline !== ALL || filters.project !== ALL || filters.customer !== ALL || filters.status !== ALL;
}

function matchesNamed(named: MyWorkNamed | null, filter: string): boolean {
  if (filter === ALL) return true;
  if (filter === NONE) return named === null;
  return named?.id === filter;
}

export function matchesFilters(entry: MyWorkEntry, filters: MyWorkFilters, today: Ymd): boolean {
  if (filters.deadline !== ALL && deadlineBucket(entry.deadline, today) !== filters.deadline) return false;
  if (filters.status !== ALL && entry.status !== filters.status) return false;
  return matchesNamed(entry.project, filters.project) && matchesNamed(entry.customer, filters.customer);
}

/** Dòng hiện trong danh sách: không trùng → thẻ đang chọn (nếu có) → bộ lọc → xếp theo hạn tăng dần (chưa có hạn cuối). */
export function visibleEntries(
  entries: readonly MyWorkEntry[],
  view: { card: MyWorkCard | null; filters: MyWorkFilters },
  today: Ymd,
): MyWorkEntry[] {
  return uniqueEntries(entries)
    .filter((entry) => view.card === null || entryCards(entry, today).includes(view.card))
    .filter((entry) => matchesFilters(entry, view.filters, today))
    .sort(compareEntries);
}

const collator = new Intl.Collator("vi", { sensitivity: "base", numeric: true });

function uniqueNamed(values: readonly (MyWorkNamed | null)[]): MyWorkNamed[] {
  const byId = new Map<string, MyWorkNamed>();
  for (const value of values) if (value && !byId.has(value.id)) byId.set(value.id, value);
  return [...byId.values()].sort((a, b) => collator.compare(a.name, b.name));
}

/** Dự án / khách hàng có trong danh sách (lựa chọn của bộ lọc) + có việc không thuộc dự án / không có khách hàng không. */
export function filterChoices(entries: readonly MyWorkEntry[]) {
  return {
    projects: uniqueNamed(entries.map((e) => e.project)),
    customers: uniqueNamed(entries.map((e) => e.customer)),
    hasNoProject: entries.some((e) => e.project === null),
    hasNoCustomer: entries.some((e) => e.customer === null),
  };
}

/**
 * Việc chưa Hoàn thành có hạn từ hôm nay tới hết `days` ngày tới (cột phải "Hạn 7 ngày tới"), hạn sớm trước. OGS-330: `keep` = bộ lọc của
 * danh sách chính (planFacetKeep — ưu tiên / Chờ người khác / Không gian / từ khoá) để thẻ không có việc mà danh sách chính không có; việc
 * người xem đã lưu trữ không vào thẻ (danh sách mặc định không có).
 */
export function upcomingDeadlines(entries: readonly MyWorkEntry[], today: Ymd, days = 7, keep?: (entry: MyWorkEntry) => boolean): MyWorkEntry[] {
  const last = addDays(today, days);
  return uniqueEntries(entries)
    .filter((e) => !isClosedStatus(e.status) && !e.archived && e.deadline !== null && e.deadline >= today && e.deadline <= last)
    .filter((e) => !keep || keep(e))
    .sort(compareEntries);
}

// ---------- Lưu trong trình duyệt ----------

export const MY_TASKS_PREFS_KEY = "ogs.myTasks.prefs.v1";

export interface MyTasksPrefs {
  scope: MyWorkScope;
  filters: MyWorkFilters;
}

/** Đọc lựa chọn đã lưu (JSON bất kỳ). Phạm vi không còn được phép → "Của tôi"; giá trị lạ → mặc định. */
export function parseMyTasksPrefs(raw: unknown, allowed: readonly MyWorkScope[]): MyTasksPrefs {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const f = obj.filters && typeof obj.filters === "object" ? (obj.filters as Record<string, unknown>) : {};
  const deadlineIds: readonly string[] = [ALL, ...DEADLINE_BUCKET_IDS];
  return {
    scope: isMyWorkScope(obj.scope) && allowed.includes(obj.scope) ? obj.scope : "mine",
    filters: {
      deadline: typeof f.deadline === "string" && deadlineIds.includes(f.deadline) ? (f.deadline as DeadlineFilter) : ALL,
      project: isIdFilter(f.project) ? f.project : ALL,
      customer: isIdFilter(f.customer) ? f.customer : ALL,
      status: typeof f.status === "string" && (STATUSES as readonly string[]).includes(f.status) ? (f.status as WorkItemStatus) : ALL,
    },
  };
}
