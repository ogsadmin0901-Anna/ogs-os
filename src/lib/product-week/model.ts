import { MINUTES_PER_DAY, blockSpan, type Ymd } from "@/lib/calendar-time";
import type { ProductWeekBlock, ProductWeekPerson, ProductWeekSummary, ProductWeekTask } from "@/lib/product-week/types";
import { isClosedStatus } from "@/lib/work-item-status";

// Calendar → "Theo sản phẩm" — phần THUẦN (không import server): đặt khối lên lưới, cộng phút, tổng tuần, thứ tự việc.
// Test: model.test.ts (npx tsx --tsconfig tsconfig.json --test src/lib/product-week/model.test.ts).

const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });

export type ProductTaskKind = ProductWeekTask["kind"];

/** Khoá 1 việc trong Map: "item:<id>" · "subtask:<id>". */
export function taskRefKey(kind: ProductTaskKind, id: string): string {
  return `${kind}:${id}`;
}

// ---------- Khối lịch ----------

/**
 * Vị trí 1 khối trên lưới (giờ VN) — như placeBlock của lưới Lịch. Khối vắt qua nửa đêm (dữ liệu cũ / lỗi) → kẹp về ngày
 * bắt đầu (kết thúc muộn nhất 24:00); endAt ≤ startAt → khối 0 phút.
 */
export function placeBlockSpan(startAt: Date, endAt: Date): { day: Ymd; startMin: number; endMin: number } {
  const span = blockSpan(startAt, endAt);
  const endMin = Math.max(span.startMin, Math.min(span.endMin, MINUTES_PER_DAY));
  return { day: span.day, startMin: span.startMin, endMin };
}

export function blockMinutes(block: Pick<ProductWeekBlock, "startMin" | "endMin">): number {
  return Math.max(0, block.endMin - block.startMin);
}

/** Việc gắn khối: subtask ưu tiên (nếu có trong danh sách), không thì work item; không thuộc danh sách → null. */
export function resolveBlockTask(
  link: { workItemId: string | null; subtaskId: string | null },
  known: { itemIds: ReadonlySet<string>; subtaskIds: ReadonlySet<string> },
): ProductWeekBlock["task"] {
  if (link.subtaskId && known.subtaskIds.has(link.subtaskId)) return { kind: "subtask", id: link.subtaskId };
  if (link.workItemId && known.itemIds.has(link.workItemId)) return { kind: "item", id: link.workItemId };
  return null;
}

/** Phút đã xếp lịch theo việc (khoá taskRefKey): khối subtask tính cho subtask, khối gắn thẳng việc tính cho việc. */
export function minutesByTask(blocks: readonly Pick<ProductWeekBlock, "task" | "startMin" | "endMin">[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const block of blocks) {
    if (!block.task) continue;
    const key = taskRefKey(block.task.kind, block.task.id);
    totals.set(key, (totals.get(key) ?? 0) + blockMinutes(block));
  }
  return totals;
}

// ---------- Việc ----------

/** Hạn chót đã qua (trước hôm nay) mà chưa xong. */
export function isOverdue(deadline: Ymd | null, status: string, today: Ymd): boolean {
  return deadline !== null && deadline < today && !isClosedStatus(status);
}

/** Đơn vị tính % tuần: bỏ subtask khi việc cha cũng nằm trong danh sách (% việc cha đã là TB các subtask) — như weekUnits. */
export function productUnits<T extends Pick<ProductWeekTask, "kind" | "id" | "parent">>(tasks: readonly T[]): T[] {
  const items = new Set(tasks.filter((task) => task.kind === "item").map((task) => task.id));
  return tasks.filter((task) => !(task.kind === "subtask" && task.parent && items.has(task.parent.id)));
}

type SummaryTask = Pick<ProductWeekTask, "kind" | "id" | "parent" | "status" | "progress" | "overdue">;

export function summarizeProductWeek(
  tasks: readonly SummaryTask[],
  blocks: readonly Pick<ProductWeekBlock, "startMin" | "endMin">[],
): ProductWeekSummary {
  const units = productUnits(tasks);
  return {
    tasks: tasks.length,
    done: tasks.filter((task) => task.status === "DONE").length,
    overdue: tasks.filter((task) => task.overdue).length,
    avgProgress: units.length === 0 ? null : Math.round(units.reduce((sum, task) => sum + task.progress, 0) / units.length),
    scheduledMinutes: blocks.reduce((sum, block) => sum + blockMinutes(block), 0),
  };
}

type SortableTask = Pick<ProductWeekTask, "status" | "overdue" | "deadline" | "key" | "title" | "id">;

/** Chưa xong trước → quá hạn trước → hạn chót sớm (không hạn xếp cuối) → mã việc (số tự nhiên) → tên → id. */
export function compareProductTasks(a: SortableTask, b: SortableTask): number {
  const doneA = a.status === "DONE" ? 1 : 0;
  const doneB = b.status === "DONE" ? 1 : 0;
  if (doneA !== doneB) return doneA - doneB;
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  if (a.key !== b.key) {
    if (a.key === null) return 1;
    if (b.key === null) return -1;
    const byKey = a.key.localeCompare(b.key, "en", { numeric: true });
    if (byKey !== 0) return byKey;
  }
  const byTitle = a.title.localeCompare(b.title, "vi");
  if (byTitle !== 0) return byTitle;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Mảng MỚI đã sắp — không sửa đầu vào. */
export function sortProductTasks<T extends SortableTask>(tasks: readonly T[]): T[] {
  return [...tasks].sort(compareProductTasks);
}

// ---------- Người ----------

/** Gộp người (bỏ trùng theo id, bỏ null), sắp theo tên (vi), cùng tên → id. */
export function collectPeople(people: readonly (ProductWeekPerson | null | undefined)[]): ProductWeekPerson[] {
  const byId = new Map<string, ProductWeekPerson>();
  for (const person of people) {
    if (person && !byId.has(person.id)) byId.set(person.id, { id: person.id, name: person.name, avatarUrl: person.avatarUrl });
  }
  return [...byId.values()].sort((a, b) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ---------- Chọn sản phẩm ----------

/**
 * Sản phẩm hiển thị: id hợp lệ (có trong danh sách) → nó; không thì sản phẩm nhiều việc nhất tuần (hoà → theo thứ tự danh
 * sách); không ai có việc → sản phẩm đầu; danh sách rỗng → null.
 */
export function pickProduct<P extends { id: string }>(
  products: readonly P[],
  wanted: string | null | undefined,
  counts: ReadonlyMap<string, number>,
): P | null {
  if (wanted) {
    const found = products.find((product) => product.id === wanted);
    if (found) return found;
  }
  let best: P | null = null;
  let bestCount = 0;
  for (const product of products) {
    const count = counts.get(product.id) ?? 0;
    if (count > bestCount) {
      best = product;
      bestCount = count;
    }
  }
  return best ?? products[0] ?? null;
}
