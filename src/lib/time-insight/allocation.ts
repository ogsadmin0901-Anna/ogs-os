import type { DayPiece } from "@/lib/time-insight/month";
import { weekOfDay } from "@/lib/time-insight/month";
import {
  TIME_KINDS,
  type Allocation,
  type MonthWeek,
  type ProductAllocation,
  type TaskAllocation,
  type TimeByKind,
  type TimeKind,
} from "@/lib/time-insight/types";

// Phân bổ thời gian của 1 người trong tháng (tab "Phân bổ thời gian"). THUẦN — test: allocation.test.ts.
// Mỗi sự kiện trên lịch (của người đó + được mời) tính ĐỦ thời lượng phần nằm trong tháng — 2 sự kiện chồng giờ thì cộng
// cả hai (đúng "đã xếp lịch cho việc gì"); thời gian TRỐNG mới gộp chồng (free-time.ts).

/** Số việc tốn giờ nhất hiện trong danh sách. */
export const TOP_TASKS = 8;

/** Đầu vào thuần của 1 khối (loader chuẩn hoá từ TimeBlock đã áp luật xem của Lịch). */
export interface InsightBlock {
  id: string;
  /** Lịch của ai (chủ khối). */
  ownerId: string;
  /** Mảnh theo ngày, đã cắt theo tháng. */
  pieces: DayPiece[];
  kind: TimeKind;
  /** Việc gắn khối (subtask ưu tiên) — null: sự kiện tự do / khối "Bận". */
  task: Omit<TaskAllocation, "minutes" | "timeKind"> | null;
  /** Sản phẩm hiệu lực (src/lib/time-block-product.ts); null = không thuộc sản phẩm nào. */
  product: { id: string; name: string } | null;
}

const BUSY_PRODUCT_NAME = "Bận (không xem được)";
const NO_PRODUCT_NAME = "Không thuộc sản phẩm";

/** Tên loại việc → nhóm: Story / User Story → story · Task · Bug · còn lại → other. */
export function kindOfTypeName(name: string | null | undefined): TimeKind {
  const normalized = (name ?? "").trim().toLowerCase();
  if (normalized === "story" || normalized === "user story" || normalized === "us") return "story";
  if (normalized === "task") return "task";
  if (normalized === "bug") return "bug";
  return "other";
}

/**
 * Loại thời gian của 1 khối: bị ẩn (gắn việc người xem không được thấy) → busy · gắn subtask → subtask · gắn việc → theo
 * loại việc · không gắn việc: có người tham gia → event (họp), không mời ai → logged (việc tự log, tính là làm việc).
 */
export function classifyBlock(input: {
  hidden: boolean;
  subtask: boolean;
  workItemType: string | null | undefined;
  linked: boolean;
  attendeeCount: number;
}): TimeKind {
  if (input.hidden) return "busy";
  if (input.subtask) return "subtask";
  if (input.linked) return kindOfTypeName(input.workItemType);
  return input.attendeeCount > 0 ? "event" : "logged";
}

export function emptyByKind(): TimeByKind {
  return Object.fromEntries(TIME_KINDS.map((kind) => [kind, 0])) as TimeByKind;
}

const pieceMinutes = (pieces: readonly DayPiece[]) => pieces.reduce((sum, p) => sum + (p.endMin - p.startMin), 0);

export const taskUnitKey = (task: { kind: "item" | "subtask"; id: string }) => `${task.kind}:${task.id}`;

function addTo(map: TimeByKind, kind: TimeKind, minutes: number): TimeByKind {
  return { ...map, [kind]: map[kind] + minutes };
}

/** Theo sản phẩm: nhiều → ít (cùng số: theo tên), rồi "Không thuộc sản phẩm", "Bận" cuối. */
function productRows(blocks: readonly InsightBlock[]): ProductAllocation[] {
  const named = new Map<string, ProductAllocation>();
  let none = 0;
  let busy = 0;
  for (const block of blocks) {
    const minutes = pieceMinutes(block.pieces);
    if (minutes <= 0) continue;
    if (block.kind === "busy") busy += minutes;
    else if (!block.product) none += minutes;
    else {
      const current = named.get(block.product.id) ?? { id: block.product.id, name: block.product.name, minutes: 0 };
      named.set(block.product.id, { ...current, minutes: current.minutes + minutes });
    }
  }
  const sorted = [...named.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "vi"));
  return [
    ...sorted,
    ...(none > 0 ? [{ id: null, name: NO_PRODUCT_NAME, minutes: none }] : []),
    ...(busy > 0 ? [{ id: null, name: BUSY_PRODUCT_NAME, minutes: busy, busy: true }] : []),
  ];
}

/** Phút theo việc (đơn vị: subtask nếu khối gắn subtask) — nhiều → ít. */
export function taskRows(blocks: readonly InsightBlock[]): TaskAllocation[] {
  const byTask = new Map<string, TaskAllocation>();
  for (const block of blocks) {
    if (!block.task) continue;
    const minutes = pieceMinutes(block.pieces);
    if (minutes <= 0) continue;
    const key = taskUnitKey(block.task);
    const current = byTask.get(key) ?? { ...block.task, timeKind: block.kind, minutes: 0 };
    byTask.set(key, { ...current, minutes: current.minutes + minutes });
  }
  return [...byTask.values()].sort((a, b) => b.minutes - a.minutes || (a.key ?? a.title).localeCompare(b.key ?? b.title, "en", { numeric: true }));
}

export function buildAllocation(blocks: readonly InsightBlock[], weeks: readonly MonthWeek[], topN = TOP_TASKS): Allocation {
  let byKind = emptyByKind();
  const weekly = new Map<string, TimeByKind>(weeks.map((week) => [week.key, emptyByKind()]));
  let blockCount = 0;
  for (const block of blocks) {
    const minutes = pieceMinutes(block.pieces);
    if (minutes <= 0) continue;
    blockCount += 1;
    byKind = addTo(byKind, block.kind, minutes);
    for (const piece of block.pieces) {
      const weekKey = weekOfDay(weeks, piece.day);
      const current = weekKey ? weekly.get(weekKey) : undefined;
      if (weekKey && current) weekly.set(weekKey, addTo(current, block.kind, piece.endMin - piece.startMin));
    }
  }
  const tasks = taskRows(blocks);
  const totalOf = (map: TimeByKind) => TIME_KINDS.reduce((sum, kind) => sum + map[kind], 0);
  return {
    totalMinutes: totalOf(byKind),
    byKind,
    byWeek: weeks.map((week) => {
      const map = weekly.get(week.key) ?? emptyByKind();
      return { weekKey: week.key, byKind: map, totalMinutes: totalOf(map) };
    }),
    byProduct: productRows(blocks),
    topTasks: tasks.slice(0, topN),
    taskCount: tasks.length,
    blockCount,
  };
}

/** Phút làm việc: mọi loại việc + việc tự log (không gồm họp / "Bận"). */
export function taskLinkedMinutes(byKind: TimeByKind): number {
  return byKind.story + byKind.task + byKind.bug + byKind.subtask + byKind.other + byKind.logged;
}
