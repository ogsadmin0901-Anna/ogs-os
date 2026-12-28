import type { WorkItemStatus } from "@prisma/client";
import { SUBTASK_STATUSES, isClosedStatus } from "@/lib/work-item-status";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isWaitingEntry } from "@/lib/work-waiting-model";
import { effectiveWorkDate } from "@/lib/work-rollover-model";
import { CLIENT_KEY, normalizeSearch, type SpaceEntry } from "@/lib/my-work-space-model";
import { blockCounts, blockNamesCustomer, buildBlocks, compareInBlock, type BlockEntry, type WorkBlock } from "@/lib/my-work-group-model";
import {
  closedDayOf,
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
//  - OGS-349 (PR 2) — thay một số luật ở trên:
//    · Việc KHÔNG có cả Ngày làm lẫn Deadline (kể cả đã xong) luôn ở khối "Chưa có ngày": việc đang mở hiện ở mọi kỳ; việc đã đóng chỉ
//      hiện ở kỳ chứa ngày đóng. Khối này KHÔNG vào 4 thẻ và tiến độ.
//    · 4 thẻ + tiến độ chỉ tính việc trong kỳ (`dated`): tiến độ = Hoàn thành ÷ số việc trong kỳ (hết lỗi 19/50 do cộng backlog).
//    · Thẻ Hoàn thành đang chọn: dòng xếp theo ngày đóng (mới nhất trước). Ngày đóng = lúc đổi sang Hoàn thành (src/lib/my-work.ts).
//    · Chế độ Kanban: 5 cột To-do · In progress · Waiting (Bị chặn) · Review (Chờ duyệt) · Done — cùng tập việc với Danh sách (đã lọc thẻ,
//      gồm khối Chưa có ngày). Việc "Đang chờ" (OGS-311) ở cột trạng thái thật. Luật kéo thả: kanbanMoveCheck (máy chủ kiểm lại ở
//      actions/work-items.ts moveKanbanTask).

export type V3Card = "open" | "overdue" | "waiting" | "done";
export const V3_CARDS: readonly V3Card[] = ["open", "overdue", "waiting", "done"];
/** Thẻ đang lọc bảng — "all" = không thẻ nào (mọi việc trong kỳ). */
export type V3CardFilter = V3Card | "all";
export const DEFAULT_V3_CARD: V3CardFilter = "open";
export const isV3CardFilter = (v: unknown): v is V3CardFilter => v === "all" || (V3_CARDS as readonly unknown[]).includes(v);

/** Chế độ xem: Danh sách / Kanban (OGS-349) / Lịch. */
export type V3Mode = "list" | "kanban" | "calendar";
export const V3_MODES: readonly V3Mode[] = ["list", "kanban", "calendar"];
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

/** OGS-349: việc không có cả Ngày làm lẫn Deadline (mọi trạng thái) — thuộc khối "Chưa có ngày", không vào tiến độ / 4 thẻ. */
export function hasNoDate(e: Pick<MyWorkEntry, "deadline" | "startDate">): boolean {
  return !e.deadline && !e.startDate;
}

/** Việc của khối "Chưa có ngày" ở kỳ đang xem: không ngày; đang mở → mọi kỳ, đã đóng → chỉ kỳ chứa ngày đóng. */
export function isNoDateEntry(e: Pick<MyWorkEntry, "status" | "deadline" | "startDate" | "closedAt">, range?: PlanRange): boolean {
  if (!hasNoDate(e)) return false;
  if (!isClosedStatus(e.status)) return true;
  if (!range) return false;
  const closed = closedDayOf(e);
  return !!closed && closed >= range.start && closed <= range.end;
}

/**
 * Ngày xếp việc trong kỳ (null = ngoài kỳ): luật kế hoạch cũ, thêm việc chưa xong có Ngày làm trong kỳ. Lưới Lịch V3 và chấm lịch nhỏ
 * (loadMyTaskDayMarks — OGS-350) cùng dùng hàm này.
 */
export function v3DayOf(e: Pick<MyWorkEntry, "status" | "deadline" | "startDate" | "closedAt" | "waiting">, range: PlanRange, view: PlanView, today: Ymd): Ymd | null {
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
  /** Việc khối "Chưa có ngày" đã qua bộ lọc + ô tìm — chưa lọc theo thẻ. Không tính vào `counts` / `progress` (OGS-349). */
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
  opts: {
    view: PlanView;
    anchor: Ymd;
    now: Date;
    filters: Pick<PlanFilters, "priorities" | "workspace" | "waiting">;
    search?: string;
    card: V3CardFilter;
    /**
     * OGS-342: danh sách đặt sẵn (link "Lọc từ CEO" — máy chủ đã chọn đúng việc bằng hàm lọc chung của Tab 5): KHÔNG theo kỳ đang xem,
     * không bỏ việc đã lưu trữ — việc có hạn xếp vào ngày hạn, việc không có hạn vào khối "Chưa có ngày". Bộ lọc + ô tìm vẫn áp.
     */
    pinned?: boolean;
  },
): V3Result<E> {
  const range = planRange(opts.view, opts.anchor);
  const today = vnYmd(opts.now);
  const query = normalizeSearch(opts.search);
  const dated: E[] = [];
  const noDate: E[] = [];
  const days = new Map<E, Ymd>();
  for (const e of entries) {
    if (opts.pinned) {
      if (!matchesPlanFacets(e, opts.filters) || !matchesV3Search(e, query)) continue;
      if (e.deadline) {
        days.set(e, e.deadline);
        dated.push(e);
      } else noDate.push(e);
      continue;
    }
    if (!isV3ListEntry(e) || !matchesPlanFacets(e, opts.filters) || !matchesV3Search(e, query)) continue;
    // OGS-349: việc không ngày (kể cả đã xong) chỉ ở khối "Chưa có ngày" — không xếp vào kỳ theo ngày đóng.
    if (hasNoDate(e)) {
      if (isNoDateEntry(e, range)) noDate.push(e);
      continue;
    }
    const day = v3DayOf(e, range, opts.view, today);
    if (day) {
      days.set(e, day);
      dated.push(e);
    }
  }
  // OGS-349: 4 thẻ + tiến độ chỉ tính việc trong kỳ — không cộng khối "Chưa có ngày".
  const counts = v3Counts(dated, opts.now);
  const progress = planProgress({ all: dated.length, done: counts.done, open: 0, overdue: 0, cancelled: 0, archived: 0 });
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
  /**
   * OGS-376: số việc Hoàn thành trong `rows` (dòng đang hiện) — đầu khối ghi "N việc hiển thị · M xong" theo số này, không theo `done`
   * (`done` đếm cả việc xong đang bị thẻ "Chưa xong" ẩn).
   */
  shownDone: number;
}

/** OGS-376: số việc Hoàn thành trong các dòng đang hiện. */
export function v3ShownDone(rows: readonly { status: string }[]): number {
  return rows.filter((e) => e.status === "DONE").length;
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

/** OGS-349: ngày đóng mới nhất trước (thiếu ngày đóng → cuối); cùng lúc giữ thứ tự cũ. */
function byClosedDesc<E extends { closedAt?: string | null }>(a: E, b: E): number {
  const ca = a.closedAt ?? "";
  const cb = b.closedAt ?? "";
  return ca === cb ? 0 : ca < cb ? 1 : -1;
}

/**
 * Dòng đang hiện theo thẻ: chỉ giữ dòng khớp thẻ · "Mọi việc": việc đã đóng xuống cuối · OGS-349: thẻ Hoàn thành → xếp theo ngày đóng
 * (mới nhất trước).
 */
export function v3CardRows<E extends V3Entry>(rows: readonly E[], card: V3CardFilter, now: Date): E[] {
  const kept = rows.filter((e) => matchesV3Card(e, card, now));
  if (card === "all") return closedLast(kept);
  if (card === "done") return kept.sort(byClosedDesc);
  return kept;
}

/** Khối của bảng (theo "Nhóm theo") + khối cuối "Chưa có ngày". */
export function buildV3Blocks<E extends BlockableEntry>(
  result: V3Result<E>,
  groupBy: MyWorkGroupBy,
  opts: { viewerId: string | null | undefined; now: Date },
): V3Block<E>[] {
  const keep = (rows: readonly E[]) => v3CardRows(rows, result.card, opts.now);
  const blocks: V3Block<E>[] = [];
  for (const block of buildBlocks(result.dated, groupBy, opts)) {
    const hideCustomer = blockNamesCustomer(block);
    if (groupBy === "space" && block.key === CLIENT_BLOCK_KEY) {
      // Gom theo dòng đang hiện: việc cha bị thẻ lọc ẩn thì việc con vẫn hiện (lẻ, kèm "thuộc <việc cha>").
      const rows = collapseSubtasks(keep(block.entries));
      const entries = collapseSubtasks(block.entries);
      if (rows.length > 0)
        blocks.push({ ...block, entries, ...blockCounts(entries, opts.now), rows, shownDone: v3ShownDone(rows), hideCustomer, parentNote: true });
      continue;
    }
    const rows = keep(block.entries);
    if (rows.length > 0) blocks.push({ ...block, rows, shownDone: v3ShownDone(rows), hideCustomer, parentNote: false });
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
      shownDone: v3ShownDone(noDateRows),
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

// ---------- OGS-349: Kanban ----------

/** 5 cột theo thứ tự: To-do = Cần làm · In progress = Đang làm · Waiting = Bị chặn · Review = Chờ duyệt · Done = Hoàn thành. Hủy không có cột. */
export const KANBAN_COLUMNS = ["TODO", "IN_PROGRESS", "BLOCKED", "IN_REVIEW", "DONE"] as const satisfies readonly WorkItemStatus[];
export type KanbanColumn = (typeof KANBAN_COLUMNS)[number];
export const isKanbanColumn = (v: unknown): v is KanbanColumn => typeof v === "string" && (KANBAN_COLUMNS as readonly string[]).includes(v);

export interface KanbanColumnData<E> {
  status: KanbanColumn;
  entries: E[];
}

/**
 * Chia việc vào 5 cột: cùng tập việc với Danh sách (việc trong kỳ + khối "Chưa có ngày", đã qua bộ lọc + ô tìm + thẻ đang chọn). Trong cột:
 * quá hạn trước, rồi hạn gần → xa, ưu tiên; cột Done (và thẻ Hoàn thành) theo ngày đóng mới nhất. Việc Hủy không vào cột nào.
 */
export function buildV3Kanban<E extends V3Entry & BlockEntry>(result: Pick<V3Result<E>, "dated" | "noDate" | "card">, now: Date): KanbanColumnData<E>[] {
  const rows = v3CardRows([...result.dated, ...result.noDate], result.card, now);
  const inBlock = compareInBlock(now);
  return KANBAN_COLUMNS.map((status) => {
    const entries = rows.filter((e) => e.status === status);
    return { status, entries: status === "DONE" ? entries.sort(byClosedDesc) : entries.sort(inBlock) };
  });
}

/** Việc cần duyệt (không kéo thẳng sang Done): theo luồng Trình (có Người duyệt / space HR & FIN / Người duyệt mốc) hoặc đang Chờ duyệt. */
export function kanbanNeedsApproval(input: {
  status: string;
  reviewerId?: string | null;
  approverId?: string | null;
  hrFin?: boolean;
  /** Người làm là Agent AI — việc đi dây chuyền agent, không theo luồng Trình. */
  assigneeIsAgent?: boolean;
}): boolean {
  if (input.status === "IN_REVIEW") return true;
  if (input.assigneeIsAgent) return false;
  return !!input.hrFin || !!input.reviewerId || !!input.approverId;
}

export type KanbanMoveCheck =
  /** Thả lại đúng cột cũ — không làm gì. */
  | { kind: "same" }
  /** Vào Waiting: mở hộp lý do (bắt buộc), lưu thì Bị chặn + lý do. */
  | { kind: "reason" }
  /** Bị chặn: card quay về. needsApproval = việc cần duyệt kéo vào Done · subtaskStatus = việc con không có trạng thái này. */
  | { kind: "denied"; reason: "needsApproval" | "subtaskStatus" }
  | { kind: "ok" };

/** Luật kéo thả / menu đổi trạng thái của card (máy chủ kiểm lại ở moveKanbanTask). */
export function kanbanMoveCheck(
  entry: { kind: "item" | "subtask"; status: WorkItemStatus; needsApproval?: boolean },
  to: KanbanColumn,
): KanbanMoveCheck {
  if (entry.status === to) return { kind: "same" };
  if (entry.kind === "subtask" && !(SUBTASK_STATUSES as readonly string[]).includes(to)) return { kind: "denied", reason: "subtaskStatus" };
  if (to === "DONE" && (entry.needsApproval || entry.status === "IN_REVIEW")) return { kind: "denied", reason: "needsApproval" };
  if (to === "BLOCKED") return { kind: "reason" };
  return { kind: "ok" };
}

/** Cột card có thể chuyển sang ở menu (bỏ cột hiện tại + cột bị chặn theo luật). */
export function kanbanMenuTargets(entry: { kind: "item" | "subtask"; status: WorkItemStatus; needsApproval?: boolean }): KanbanColumn[] {
  return KANBAN_COLUMNS.filter((to) => {
    const check = kanbanMoveCheck(entry, to);
    return check.kind === "ok" || check.kind === "reason";
  });
}

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const KANBAN_MSG = {
  needsApproval: "Việc cần duyệt — chuyển sang Review",
  subtaskStatus: "Việc con chỉ có Cần làm, Đang làm, Hoàn thành",
} as const;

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
