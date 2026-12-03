import type { Priority } from "@prisma/client";
import { addDays, calendarWeekStart, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkGrouping, MyWorkSpace, MyWorkSubtaskEntry } from "@/lib/my-work-types";

// Nhóm danh sách "Việc của tôi" — THUẦN (không React), dùng ở client. "Theo hạn": Quá hạn / Hôm nay / Tuần này /
// Sau đó / Chưa có hạn (hạn của subtask chưa đặt = hạn việc cha). "Theo space": mỗi space 1 nhóm. Trong 1 nhóm, subtask
// của tôi thụt vào dưới việc cha khi việc cha cũng là của tôi và cùng nhóm; ngược lại là dòng riêng ("thuộc APP-12 …").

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

/** Hạn sớm trước (chưa có hạn cuối) → ưu tiên cao trước → mã / tên. */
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

export interface MyWorkRowNode {
  entry: MyWorkEntry;
  /** Subtask của tôi thụt vào dưới dòng việc cha (chỉ dòng work item). */
  children: MyWorkSubtaskEntry[];
}

export interface MyWorkSection {
  id: string;
  label: string;
  tone: SectionTone;
  /** Nhóm theo space → space đó. */
  space: MyWorkSpace | null;
  rows: MyWorkRowNode[];
  /** Số việc + subtask trong nhóm. */
  count: number;
  /** Tổng phút còn lại theo ước lượng của nhóm. */
  remainingMinutes: number;
}

/** Xếp + lồng subtask dưới việc cha cùng nhóm. */
export function nestEntries(entries: readonly MyWorkEntry[]): MyWorkRowNode[] {
  const sorted = [...entries].sort(compareEntries);
  const itemIds = new Set(sorted.flatMap((entry) => (entry.kind === "item" ? [entry.id] : [])));
  const children = new Map<string, MyWorkSubtaskEntry[]>();
  for (const entry of sorted) {
    if (entry.kind !== "subtask" || !itemIds.has(entry.parent.id)) continue;
    children.set(entry.parent.id, [...(children.get(entry.parent.id) ?? []), entry]);
  }
  return sorted.flatMap((entry): MyWorkRowNode[] => {
    if (entry.kind === "item") return [{ entry, children: children.get(entry.id) ?? [] }];
    return itemIds.has(entry.parent.id) ? [] : [{ entry, children: [] }];
  });
}

const sumRemaining = (entries: readonly MyWorkEntry[]) =>
  entries.reduce((sum, entry) => sum + (entry.remainingMinutes ?? 0), 0);

function section(id: string, label: string, tone: SectionTone, space: MyWorkSpace | null, entries: MyWorkEntry[]): MyWorkSection {
  return { id, label, tone, space, rows: nestEntries(entries), count: entries.length, remainingMinutes: sumRemaining(entries) };
}

function byDeadline(entries: readonly MyWorkEntry[], today: Ymd): MyWorkSection[] {
  return DEADLINE_BUCKETS.flatMap((bucket) => {
    const inBucket = entries.filter((entry) => deadlineBucket(entry.deadline, today) === bucket.id);
    return inBucket.length > 0 ? [section(bucket.id, bucket.label, bucket.tone, null, inBucket)] : [];
  });
}

function bySpace(entries: readonly MyWorkEntry[]): MyWorkSection[] {
  const spaces = new Map<string, { space: MyWorkSpace; entries: MyWorkEntry[] }>();
  for (const entry of entries) {
    const group = spaces.get(entry.space.id) ?? { space: entry.space, entries: [] };
    spaces.set(entry.space.id, { space: group.space, entries: [...group.entries, entry] });
  }
  return [...spaces.values()]
    .sort((a, b) => collator.compare(a.space.name, b.space.name))
    .map((group) => section(group.space.id, group.space.name, "neutral", group.space, group.entries));
}

export function buildSections(entries: readonly MyWorkEntry[], grouping: MyWorkGrouping, today: Ymd): MyWorkSection[] {
  return grouping === "space" ? bySpace(entries) : byDeadline(entries, today);
}

export interface MyWorkStats {
  open: number;
  items: number;
  subtasks: number;
  overdue: number;
  dueThisWeek: number;
}

export function myWorkStats(entries: readonly MyWorkEntry[], today: Ymd): MyWorkStats {
  const buckets = entries.map((entry) => deadlineBucket(entry.deadline, today));
  return {
    open: entries.length,
    items: entries.filter((entry) => entry.kind === "item").length,
    subtasks: entries.filter((entry) => entry.kind === "subtask").length,
    overdue: buckets.filter((bucket) => bucket === "overdue").length,
    dueThisWeek: buckets.filter((bucket) => bucket === "today" || bucket === "week").length,
  };
}
