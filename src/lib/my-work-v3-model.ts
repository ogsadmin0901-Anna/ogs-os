import { isClosedStatus } from "@/lib/work-item-status";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isWaitingEntry } from "@/lib/work-waiting-model";
import { effectiveWorkDate } from "@/lib/work-rollover-model";
import { CLIENT_KEY, normalizeSearch, type SpaceEntry } from "@/lib/my-work-space-model";
import { blockCounts, blockNamesCustomer, buildBlocks, compareInBlock, type BlockEntry, type WorkBlock } from "@/lib/my-work-group-model";
import {
  isOverdueEntry,
  matchesPlanFacets,
  planDayOf,
  planProgress,
  planRange,
  type MyWorkGroupBy,
  type PlanFilters,
  type PlanRange,
  type PlanView,
} from "@/lib/my-work-plan-model";

// OGS-318 — trang Công việc V3 (máy tính): 4 thẻ số · bảng 1 dòng / việc chia khối theo "Nhóm theo" · khối cuối "Chưa có ngày". THUẦN
// (client + test my-work-v3-model.test.ts). Dữ liệu = việc đã tải theo kỳ (src/lib/my-work.ts — cùng nguồn với GET /api/v1/tasks).
// Luật (spec OGS-318 mục 5 / 7 / 12):
//  - Việc thuộc kỳ: như kế hoạch cũ (planDayOf — hạn trong kỳ · đã đóng trong kỳ · Ngày của hôm nay: việc quá hạn / tới ngày follow-up)
//    HOẶC việc chưa xong có Ngày làm (OGS-312, Ngày làm cũ coi như hôm nay — effectiveWorkDate) trong kỳ. Deadline gốc không đổi.
//  - Khối "Chưa có ngày" (Q3): việc chưa xong KHÔNG có Ngày làm và KHÔNG có Deadline — hiện ở mọi kỳ, luôn là khối cuối.
//  - Luôn bỏ việc Đã hủy và việc người xem đã lưu trữ (đợt 2 sẽ cho xem bằng bộ lọc Status).
//  - 4 thẻ (không cộng thành tổng — 1 việc có thể ở nhiều thẻ): Chưa xong = việc chưa đóng · Quá hạn = chưa đóng, Deadline gốc đã qua ·
//    Đang chờ = chưa đóng và (Bị chặn HOẶC có "Đang chờ" — OGS-311) · Hoàn thành = việc Hoàn thành trong kỳ. Thẻ đang chọn lọc bảng; bấm lại
//    thẻ đang chọn = bỏ lọc (mọi việc trong kỳ). Mặc định Chưa xong.
//  - Số thẻ + tiến độ tính trên việc đã qua bộ lọc (ưu tiên, Không gian, chờ người khác) + ô tìm — đúng việc người xem được thấy (máy chủ
//    đã chặn theo phạm vi). Tiến độ = Hoàn thành ÷ tổng việc (kỳ + Chưa có ngày, đã bỏ Hủy / lưu trữ), làm tròn xuống, mẫu 0 → 0%.
//  - Tìm không dấu: tên, ghi chú, mã việc, Nhãn hàng, Khách, Dự án.
//  - Khối: chia trên mọi việc trong kỳ (để đầu khối có "xong / tổng"), rồi chỉ giữ dòng khớp thẻ; khối không còn dòng nào → bỏ.
//    Lọc "Mọi việc": việc đã đóng xuống cuối khối.
//  - OGS-345: khối Khách hàng (Nhóm theo Không gian) — việc con không thành dòng riêng khi việc cha cũng là 1 dòng của khối; việc con lẻ vẫn
//    hiện, kèm "thuộc <việc cha>" (cờ parentNote). Số "N việc hiển thị" = số dòng sau khi gom; "xong" / tổng cũng tính sau khi gom. 4 thẻ số
//    và các khối khác không đổi.
//  - OGS-345: ô Brand = "Nhãn · Khách" (v3BrandCell); khối có tên là tên khách (hideCustomer) không lặp tên khách.

export type V3Card = "open" | "overdue" | "waiting" | "done";
export const V3_CARDS: readonly V3Card[] = ["open", "overdue", "waiting", "done"];
/** Thẻ đang lọc bảng — "all" = không thẻ nào (mọi việc trong kỳ). */
export type V3CardFilter = V3Card | "all";
export const DEFAULT_V3_CARD: V3CardFilter = "open";
export const isV3CardFilter = (v: unknown): v is V3CardFilter => v === "all" || (V3_CARDS as readonly unknown[]).includes(v);

/** Chế độ xem: Danh sách / Lịch (Kanban — PR đợt 2). */
export type V3Mode = "list" | "calendar";
export const V3_MODES: readonly V3Mode[] = ["list", "calendar"];
export const DEFAULT_V3_MODE: V3Mode = "list";
export const isV3Mode = (v: unknown): v is V3Mode => typeof v === "string" && (V3_MODES as readonly string[]).includes(v);

type V3Entry = Pick<
  MyWorkEntry,
  "status" | "deadline" | "deadlineTime" | "startDate" | "closedAt" | "waiting" | "archived" | "priority" | "workspace" | "customer" | "area" | "title" | "note" | "key"
> & { brand?: { name: string } | null; project?: { name: string } | null };

/** Việc thuộc danh sách V3: không Đã hủy, người xem chưa lưu trữ. */
export const isV3ListEntry = (e: Pick<MyWorkEntry, "status" | "archived">): boolean => e.status !== "CANCELLED" && !e.archived;

/** Thẻ Đang chờ: chưa đóng và (Bị chặn HOẶC có "Đang chờ"). */
export function isV3WaitingEntry(e: Pick<MyWorkEntry, "status" | "waiting">): boolean {
  if (isClosedStatus(e.status)) return false;
  return e.status === "BLOCKED" || isWaitingEntry(e);
}

/** Khối "Chưa có ngày": chưa đóng, không Ngày làm, không Deadline. */
export function isNoDateEntry(e: Pick<MyWorkEntry, "status" | "deadline" | "startDate">): boolean {
  return !isClosedStatus(e.status) && !e.deadline && !e.startDate;
}

/** Ngày xếp việc trong kỳ (null = ngoài kỳ): luật kế hoạch cũ, thêm việc chưa xong có Ngày làm trong kỳ. */
export function v3DayOf(e: V3Entry, range: PlanRange, view: PlanView, today: Ymd): Ymd | null {
  const day = planDayOf(e, range, view, today);
  if (day) return day;
  if (isClosedStatus(e.status)) return null;
  const work = effectiveWorkDate(e, today);
  return work && work >= range.start && work <= range.end ? work : null;
}

/** Tìm không dấu trong tên, ghi chú, mã, Nhãn hàng, Khách, Dự án. Từ khoá rỗng = khớp mọi việc. */
export function matchesV3Search(e: V3Entry, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const fields = [e.title, e.note, e.key, e.brand?.name, e.customer?.name, e.project?.name];
  return fields.some((f) => normalizeSearch(f).includes(normalizedQuery));
}

/** Việc khớp thẻ đang lọc. */
export function matchesV3Card(e: V3Entry, card: V3CardFilter, now: Date): boolean {
  switch (card) {
    case "all":
      return true;
    case "open":
      return !isClosedStatus(e.status);
    case "overdue":
      return isOverdueEntry(e, now);
    case "waiting":
      return isV3WaitingEntry(e);
    case "done":
      return e.status === "DONE";
  }
}

export type V3Counts = Record<V3Card, number>;

export function v3Counts(entries: readonly V3Entry[], now: Date): V3Counts {
  const counts: V3Counts = { open: 0, overdue: 0, waiting: 0, done: 0 };
  for (const e of entries) {
    if (e.status === "DONE") counts.done += 1;
    if (isClosedStatus(e.status)) continue;
    counts.open += 1;
    if (isOverdueEntry(e, now)) counts.overdue += 1;
    if (isV3WaitingEntry(e)) counts.waiting += 1;
  }
  return counts;
}

export interface V3Result<E> {
  range: PlanRange;
  /** Việc trong kỳ (có ngày) đã qua bộ lọc + ô tìm — CHƯA lọc theo thẻ (đầu khối tính "xong / tổng" trên tập này). */
  dated: E[];
  /** Việc khối "Chưa có ngày" đã qua bộ lọc + ô tìm — chưa lọc theo thẻ. */
  noDate: E[];
  /** Ngày xếp của từng việc trong `dated`. */
  days: Map<E, Ymd>;
  counts: V3Counts;
  progress: { done: number; total: number; percent: number };
  card: V3CardFilter;
}

/** Áp kỳ + bộ lọc + ô tìm lên việc đã tải. */
export function buildV3<E extends V3Entry>(
  entries: readonly E[],
  opts: { view: PlanView; anchor: Ymd; now: Date; filters: Pick<PlanFilters, "priorities" | "workspace" | "waiting">; search?: string; card: V3CardFilter },
): V3Result<E> {
  const range = planRange(opts.view, opts.anchor);
  const today = vnYmd(opts.now);
  const query = normalizeSearch(opts.search);
  const dated: E[] = [];
  const noDate: E[] = [];
  const days = new Map<E, Ymd>();
  for (const e of entries) {
    if (!isV3ListEntry(e) || !matchesPlanFacets(e, opts.filters) || !matchesV3Search(e, query)) continue;
    const day = v3DayOf(e, range, opts.view, today);
    if (day) {
      days.set(e, day);
      dated.push(e);
    } else if (isNoDateEntry(e)) noDate.push(e);
  }
  const counts = v3Counts([...dated, ...noDate], opts.now);
  const total = dated.length + noDate.length;
  const progress = planProgress({ all: total, done: counts.done, open: 0, overdue: 0, cancelled: 0, archived: 0 });
  return { range, dated, noDate, days, counts, progress, card: opts.card };
}

/** Khối của bảng V3: khối "Nhóm theo" + số dòng đang hiện. Khối "Chưa có ngày" có kind "noDate". */
export interface V3Block<E> extends Omit<WorkBlock<E>, "kind"> {
  kind: WorkBlock<E>["kind"] | "noDate";
  /** Dòng đang hiện (đã lọc theo thẻ; khối Khách hàng: đã gom việc con). */
  rows: E[];
  /** OGS-345: tên khối đã là tên khách → ô Brand không lặp tên khách. */
  hideCustomer: boolean;
  /** OGS-345: khối Khách hàng (Nhóm theo Không gian) — dòng việc con (lẻ) hiện "thuộc <việc cha>". */
  parentNote: boolean;
}

/** Việc / việc con — đủ để biết việc con thuộc việc cha nào (việc con: `parent`). */
export interface NestEntry {
  kind: "item" | "subtask";
  id: string;
  parent?: { id: string; title: string } | null;
}

type BlockableEntry = V3Entry & BlockEntry & SpaceEntry & NestEntry;

/** Khoá khối Khách hàng của "Nhóm theo Không gian". */
export const CLIENT_BLOCK_KEY = `space:${CLIENT_KEY}`;

/** OGS-345: bỏ việc con có việc cha cũng nằm trong danh sách (giữ thứ tự). Việc con lẻ giữ nguyên. */
export function collapseSubtasks<E extends NestEntry>(rows: readonly E[]): E[] {
  const items = new Set(rows.filter((r) => r.kind === "item").map((r) => r.id));
  return rows.filter((r) => r.kind !== "subtask" || !r.parent || !items.has(r.parent.id));
}

/** OGS-345: chữ ô Brand — "Nhãn · Khách"; chỉ 1 trong 2 thì hiện cái đó; `hideCustomer` = khối đã mang tên khách. Không có gì → null. */
export function v3BrandCell(
  e: { brand?: { name: string } | null; customer: { name: string } | null },
  hideCustomer: boolean,
): { brand: string | null; customer: string | null; label: string | null } {
  const brand = e.brand?.name?.trim() || null;
  const customer = hideCustomer ? null : e.customer?.name?.trim() || null;
  const label = [brand, customer].filter(Boolean).join(" · ") || null;
  return { brand, customer, label };
}

/** Đưa việc đã đóng xuống cuối (giữ thứ tự trong mỗi phần). */
function closedLast<E extends { status: string }>(rows: readonly E[]): E[] {
  return [...rows.filter((e) => !isClosedStatus(e.status)), ...rows.filter((e) => isClosedStatus(e.status))];
}

/** Khối của bảng (theo "Nhóm theo") + khối cuối "Chưa có ngày". */
export function buildV3Blocks<E extends BlockableEntry>(
  result: V3Result<E>,
  groupBy: MyWorkGroupBy,
  opts: { viewerId: string | null | undefined; now: Date },
): V3Block<E>[] {
  const keep = (rows: readonly E[]) => {
    const kept = rows.filter((e) => matchesV3Card(e, result.card, opts.now));
    return result.card === "all" ? closedLast(kept) : kept;
  };
  const blocks: V3Block<E>[] = [];
  for (const block of buildBlocks(result.dated, groupBy, opts)) {
    const hideCustomer = blockNamesCustomer(block);
    if (groupBy === "space" && block.key === CLIENT_BLOCK_KEY) {
      // Gom theo dòng đang hiện: việc cha bị thẻ lọc ẩn thì việc con vẫn hiện (lẻ, kèm "thuộc <việc cha>").
      const rows = collapseSubtasks(keep(block.entries));
      const entries = collapseSubtasks(block.entries);
      if (rows.length > 0) blocks.push({ ...block, entries, ...blockCounts(entries, opts.now), rows, hideCustomer, parentNote: true });
      continue;
    }
    const rows = keep(block.entries);
    if (rows.length > 0) blocks.push({ ...block, rows, hideCustomer, parentNote: false });
  }
  const noDateRows = keep([...result.noDate].sort(compareNoDate(opts.now)));
  if (noDateRows.length > 0) {
    const done = result.noDate.filter((e) => e.status === "DONE").length;
    blocks.push({
      key: "noDate",
      kind: "noDate",
      name: null,
      viewer: false,
      customer: null,
      space: null,
      entries: result.noDate,
      rows: noDateRows,
      hideCustomer: false,
      parentNote: false,
      done,
      total: result.noDate.length,
      overdue: 0,
    });
  }
  return blocks;
}

/** Khối "Chưa có ngày": theo PIC (tên A–Z, chưa giao cuối), rồi luật trong khối. */
function compareNoDate(now: Date): (a: BlockableEntry, b: BlockableEntry) => number {
  const inBlock = compareInBlock(now);
  return (a, b) => {
    const pa = a.assignee?.name ?? null;
    const pb = b.assignee?.name ?? null;
    if (pa !== pb) {
      if (pa === null) return 1;
      if (pb === null) return -1;
      const byName = pa.localeCompare(pb, "vi", { sensitivity: "base" });
      if (byName !== 0) return byName;
    }
    return inBlock(a, b);
  };
}

/** Số dòng đang hiện của cả bảng. */
export const v3RowCount = (blocks: readonly V3Block<unknown>[]): number => blocks.reduce((n, b) => n + b.rows.length, 0);

// ---------- Lưu lựa chọn (URL ?card=&mode= + trình duyệt) ----------

export const V3_PREFS_KEY = "ogs.myTasks.v3.view";

export interface V3Prefs {
  card: V3CardFilter;
  mode: V3Mode;
}

export const DEFAULT_V3_PREFS: V3Prefs = { card: DEFAULT_V3_CARD, mode: DEFAULT_V3_MODE };

/** Đọc lựa chọn đã lưu (JSON bất kỳ) — giá trị lạ → mặc định. */
export function parseV3Prefs(raw: unknown): V3Prefs {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { card: isV3CardFilter(obj.card) ? obj.card : DEFAULT_V3_CARD, mode: isV3Mode(obj.mode) ? obj.mode : DEFAULT_V3_MODE };
}

/** Đọc từ URL — chỉ khoá hợp lệ. */
export function v3StateFromParams(get: (name: string) => string | null | undefined): Partial<V3Prefs> {
  const out: Partial<V3Prefs> = {};
  const card = get("card");
  if (isV3CardFilter(card)) out.card = card;
  const mode = get("mode");
  if (isV3Mode(mode)) out.mode = mode;
  return out;
}

/** Ghi lên URL (giữ tham số khác); mặc định thì bỏ khoá. */
export function writeV3Params(params: URLSearchParams, state: V3Prefs): URLSearchParams {
  const next = new URLSearchParams(params);
  if (state.card === DEFAULT_V3_CARD) next.delete("card");
  else next.set("card", state.card);
  if (state.mode === DEFAULT_V3_MODE) next.delete("mode");
  else next.set("mode", state.mode);
  return next;
}
