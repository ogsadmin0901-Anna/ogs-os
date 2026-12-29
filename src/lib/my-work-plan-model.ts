import type { Priority } from "@prisma/client";
import { isClosedStatus } from "@/lib/work-item-status";
import { addDays, calendarWeekStart, isYmd, vnInstant, vnYmd, type Ymd } from "@/lib/calendar-time";
import { addMonths, daysInMonth, monthGridDays, monthStart } from "@/lib/calendar-month";
import { WORK_WORKSPACES, type WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { isMyWorkScope, type MyWorkEntry, type MyWorkScope } from "@/lib/my-work-types";
import { isWaitingEntry, waitingGroupOf } from "@/lib/work-waiting-model";
import { isFinClientEntry, isPlanSpaceKey, matchesSearch, normalizeSearch, spaceKeyMatches, spaceKeyOf, type PlanSpaceKey } from "@/lib/my-work-space-model";

// OGS-173 — kế hoạch Ngày / Tuần / Tháng của tab "Việc của tôi" (Calendar ?view=tasks) + GET /api/v1/tasks. THUẦN (client + server
// dùng chung), test: my-work-plan-model.test.ts. Luật (spec mục 5):
//  - Khoảng đang xem: Ngày = 1 ngày; Tuần = T2 → CN; Tháng = ngày 1 → ngày cuối tháng (giờ VN).
//  - Việc thuộc khoảng: hạn trong khoảng, HOẶC đã đóng (Xong / Hủy) có ngày hoàn thành trong khoảng (Ngày của hôm nay: thêm việc chưa
//    đóng quá hạn từ trước).
//  - OGS-187 — luật đếm (áp cho các ô số, tiến độ, số ở cột Không gian, lưới Tháng và GET /api/v1/tasks):
//    Hoàn thành = CHỈ việc Hoàn thành (DONE) · Chưa xong = việc chưa đóng (không gồm Đã hủy) · Tiến độ = Hoàn thành ÷ (Tất cả − Đã hủy),
//    mẫu số 0 → 0%.
//  - OGS-270: Tất cả = mọi việc TRỪ Đã hủy và việc người xem đã lưu trữ · thêm ô "Đã hủy" và "Đã lưu trữ". Việc đã lưu trữ (cờ `archived`,
//    riêng từng người) CHỈ ở ô Đã lưu trữ (kể cả khi bị hủy), không vào ô / số nào khác. Tiến độ giữ công thức cũ: Hoàn thành ÷ (Tất cả cũ −
//    Đã hủy) = Hoàn thành ÷ Tất cả mới (cùng loại việc đã lưu trữ).
//  - Quá hạn là CỜ (không phải trạng thái): chưa đóng và hạn < bây giờ. Hạn chỉ có ngày → quá hạn từ 00:00 (giờ VN) hôm sau; hạn có
//    giờ (OGS-152) → so đúng giờ.
//  - Số đếm tính SAU lọc ưu tiên + Không gian + từ khoá tìm, KHÔNG theo ô trạng thái đang chọn.
//  - Không gian (OGS-187): ô lọc nhận thêm "client:<id khách>" (luật khoá: my-work-space-model.ts — việc FIN gắn khách thuộc dòng khách).
//  - P0 / P1 / P2 = Priority Cao nhất / Cao / Trung bình; bỏ trống = mọi mức.
//  - "Chưa có hạn" (chỉ ở Ngày): việc chưa đóng không có hạn — nhóm riêng, không vào số đếm / tiến độ.
//  - OGS-311: Ngày của hôm nay thêm việc đang chờ đã tới ngày follow-up (≤ hôm nay — waitingGroupOf "followUp"), kể cả hạn xa / chưa có hạn.
//    Bộ lọc "Chờ người khác" (`waiting`) chỉ giữ việc chưa đóng đang chờ; bật lọc ở Ngày của hôm nay thì mọi việc đang chờ (cả việc hạn xa)
//    đều hiện ở hôm nay — việc chưa có hạn vẫn ở nhóm "Chưa có hạn".
//  - OGS-309: "Nhóm theo" (luật nhóm: my-work-group-model.ts) lưu cùng chỗ với bộ lọc: URL ?groupBy= + trình duyệt. OGS-318: 6 kiểu PIC ·
//    Brand · Khách · Dự án · Không gian · Không nhóm, PIC = mặc định (không ghi), giá trị lạ → PIC. Khoá `group` đã dùng cho tab Team nên dùng `groupBy`.
//  - OGS-330: lọc ưu tiên KHÔNG nhớ qua lần mở trang (trình duyệt không lưu / không đọc lại — chỉ giữ trong lúc xem; link có ?priority= vẫn
//    theo link). Nút P0 / P1 / P2: không lọc = bật đủ 3 (togglePlanPriority). Thẻ "Hạn trong 7 ngày tới", 4 ô số, tiến độ, cột Không gian
//    tính trên CÙNG tập việc với danh sách chính (planFacetKeep — ưu tiên + Chờ người khác + Không gian + từ khoá; bộ chuyển Người / Agent
//    lọc trước ở màn). Ngày: việc chưa có hạn vào ô Tất cả + Chưa xong + dòng Không gian của nó (khớp danh sách 4 khối / nhóm Chưa có hạn).

export type PlanView = "day" | "week" | "month";
export const PLAN_VIEWS: readonly PlanView[] = ["day", "week", "month"];
export const isPlanView = (v: unknown): v is PlanView => typeof v === "string" && (PLAN_VIEWS as readonly string[]).includes(v);

/**
 * Chế độ xem của màn Công việc = 3 chế độ kế hoạch. OGS-351: bỏ chế độ "focus" (OGS-310) ở cả điện thoại — link cũ ?plan=focus / lựa chọn
 * Focus đã lưu tự về Ngày, không báo gì (isLegacyFocusView).
 */
export type MyWorkView = PlanView;
export const MY_WORK_VIEWS: readonly MyWorkView[] = PLAN_VIEWS;
export const isMyWorkView = (v: unknown): v is MyWorkView => isPlanView(v);
/** OGS-351: giá trị chế độ Focus cũ (URL ?plan=focus, lựa chọn đã lưu) — đọc thành Ngày. */
export const LEGACY_FOCUS_VIEW = "focus";
export const isLegacyFocusView = (v: unknown): boolean => v === LEGACY_FOCUS_VIEW;

/**
 * Tham số tải dữ liệu của màn theo chế độ đang chọn: đúng chế độ / ngày / phạm vi. OGS-351: điện thoại dùng chung trang V3 với máy tính
 * (có ‹ › khoảng + Ngày / Tuần / Tháng) → không còn luật "điện thoại luôn tải Ngày của hôm nay" (OGS-278).
 */
export function planLoadOf(state: { view: MyWorkView; date: Ymd; scope: MyWorkScope }): { scope: MyWorkScope; view: PlanView; from: Ymd } {
  return { scope: state.scope, view: state.view, from: state.date };
}

export type PlanStatus = "all" | "open" | "done" | "overdue" | "cancelled" | "archived";
export const PLAN_STATUSES: readonly PlanStatus[] = ["all", "open", "done", "overdue", "cancelled", "archived"];
export const isPlanStatus = (v: unknown): v is PlanStatus => typeof v === "string" && (PLAN_STATUSES as readonly string[]).includes(v);

/**
 * OGS-309: "Nhóm theo" — pic = người được giao · client = Khách hàng · space = Không gian. OGS-318 (V3): + brand = Nhãn hàng · project = Dự án ·
 * none = Không nhóm; mặc định PIC (mọi phạm vi). Thứ tự = thứ tự trong ô chọn.
 */
export type MyWorkGroupBy = "pic" | "brand" | "client" | "project" | "space" | "none";
export const MY_WORK_GROUP_BYS: readonly MyWorkGroupBy[] = ["pic", "brand", "client", "project", "space", "none"];
export const DEFAULT_GROUP_BY: MyWorkGroupBy = "pic";
export const isMyWorkGroupBy = (v: unknown): v is MyWorkGroupBy => typeof v === "string" && (MY_WORK_GROUP_BYS as readonly string[]).includes(v);

export type PlanPriority = "P0" | "P1" | "P2";
export const PLAN_PRIORITIES: readonly PlanPriority[] = ["P0", "P1", "P2"];
export const PLAN_PRIORITY_VALUE: Readonly<Record<PlanPriority, Priority>> = { P0: "CRITICAL", P1: "HIGH", P2: "MEDIUM" };
export const isPlanPriority = (v: unknown): v is PlanPriority => typeof v === "string" && (PLAN_PRIORITIES as readonly string[]).includes(v);

/** Mức P của 1 Priority (Thấp → null: không có ô riêng). */
export function planPriorityOf(priority: Priority): PlanPriority | null {
  return PLAN_PRIORITIES.find((p) => PLAN_PRIORITY_VALUE[p] === priority) ?? null;
}

/** OGS-330: nút P0 / P1 / P2 đang bật — không lọc (rỗng) = bật đủ 3. */
export const isPlanPriorityOn = (priorities: readonly PlanPriority[], p: PlanPriority): boolean => priorities.length === 0 || priorities.includes(p);

/**
 * OGS-330: bấm 1 nút ưu tiên. Đang không lọc (bật đủ) → tắt nút đó (lọc 2 mức còn lại). Bật lại đủ 3 / tắt hết → về không lọc (rỗng — gồm
 * cả việc Thấp), để không bao giờ lọc mất hết việc.
 */
export function togglePlanPriority(priorities: readonly PlanPriority[], p: PlanPriority): PlanPriority[] {
  const on = PLAN_PRIORITIES.filter((x) => isPlanPriorityOn(priorities, x));
  const next = on.includes(p) ? on.filter((x) => x !== p) : PLAN_PRIORITIES.filter((x) => x === p || on.includes(x));
  return next.length === 0 || next.length === PLAN_PRIORITIES.length ? [] : next;
}

export const PLAN_WORKSPACES: readonly WorkWorkspaceValue[] = WORK_WORKSPACES;
/**
 * Lựa chọn ô lọc Không gian khi chưa có danh sách theo vai — OGS-243: Khách hàng · Tài chính · Nhân sự · OS; OGS-355: thêm General.
 */
export const PLAN_FILTER_WORKSPACES: readonly WorkWorkspaceValue[] = ["client", "finance_legal", "people", "ai_os", "general"];
/** Giá trị ô lọc Không gian: 6 workspace (OGS-171, OGS-355) hoặc "client:<id khách>" (OGS-187). */
export const isPlanWorkspace = (v: unknown): v is PlanSpaceKey => isPlanSpaceKey(v);

// ---------- Khoảng ngày ----------

export interface PlanRange {
  /** Ngày đầu (tính cả). */
  start: Ymd;
  /** Ngày cuối (tính cả). */
  end: Ymd;
}

/** Khoảng của chế độ `view` chứa ngày `anchor`. */
export function planRange(view: PlanView, anchor: Ymd): PlanRange {
  if (view === "day") return { start: anchor, end: anchor };
  if (view === "week") {
    const start = calendarWeekStart(anchor);
    return { start, end: addDays(start, 6) };
  }
  const start = monthStart(anchor);
  const [y, m] = start.split("-").map(Number);
  return { start, end: addDays(start, daysInMonth(y, m) - 1) };
}

/**
 * OGS-318 (Mockup V3): tiêu đề kỳ ngắn dạng số — Ngày "27/12/2026", Tuần / Tháng "01/12 – 31/12 / 2026"
 * (khác năm: "28/12/2026 – 03/01/2027"). Không phụ thuộc ngôn ngữ, đủ ngắn để không bị cắt ở màn 1280px.
 */
export function planRangeShortTitle(view: PlanView, anchor: Ymd): string {
  const { start, end } = planRange(view, anchor);
  const dm = (d: Ymd) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const year = (d: Ymd) => d.slice(0, 4);
  if (start === end) return `${dm(start)}/${year(start)}`;
  if (year(start) !== year(end)) return `${dm(start)}/${year(start)} – ${dm(end)}/${year(end)}`;
  return `${dm(start)} – ${dm(end)} / ${year(start)}`;
}

/** Khoảng trước / sau (step = -1 / 1). Tháng: về ngày 1 của tháng kia. */
export function shiftAnchor(view: PlanView, anchor: Ymd, step: number): Ymd {
  if (view === "day") return addDays(anchor, step);
  if (view === "week") return addDays(calendarWeekStart(anchor), 7 * step);
  return addMonths(monthStart(anchor), step);
}

/** Các ngày của khoảng (Tuần: 7 cột T2 → CN). */
export function rangeDays(range: PlanRange): Ymd[] {
  const days: Ymd[] = [];
  for (let day = range.start; day <= range.end; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Lưới tháng (T2 → CN, đủ tuần chứa cả tháng — 4 đến 6 hàng). */
export function monthGrid(anchor: Ymd): Ymd[] {
  const { start, end } = planRange("month", anchor);
  const all = monthGridDays(start);
  const lastWeekStart = calendarWeekStart(end);
  return all.filter((day) => day < addDays(lastWeekStart, 7));
}

/** Khoảng thời điểm [00:00 ngày đầu, 00:00 sau ngày cuối) giờ VN — để lọc ngày hoàn thành trên DB. */
export function rangeInstants(range: PlanRange): { from: Date; to: Date } {
  return { from: vnInstant(range.start, 0), to: vnInstant(addDays(range.end, 1), 0) };
}

// ---------- Quá hạn / hoàn thành ----------

type DueEntry = Pick<MyWorkEntry, "deadline" | "deadlineTime">;
type PlanEntry = Pick<MyWorkEntry, "status" | "deadline" | "deadlineTime" | "priority" | "workspace" | "closedAt" | "customer" | "area" | "title" | "note" | "archived" | "waiting">;

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Mốc bắt đầu quá hạn (ms): có giờ → đúng giờ đó (GMT+7); chỉ ngày → 00:00 hôm sau (GMT+7). Chưa có hạn → null. */
export function overdueFromMs(entry: DueEntry): number | null {
  if (!entry.deadline) return null;
  const hm = entry.deadlineTime ? HM.exec(entry.deadlineTime) : null;
  if (hm) return vnInstant(entry.deadline, Number(hm[1]) * 60 + Number(hm[2])).getTime();
  return vnInstant(addDays(entry.deadline, 1), 0).getTime();
}

/** Cờ Quá hạn: chưa đóng và hạn < bây giờ (giờ VN). Không đổi trạng thái gốc của việc. */
export function isOverdueEntry(entry: Pick<MyWorkEntry, "status" | "deadline" | "deadlineTime">, now: Date): boolean {
  if (isClosedStatus(entry.status)) return false;
  const from = overdueFromMs(entry);
  if (from === null) return false;
  // Hạn có giờ: quá hạn khi hạn < bây giờ; chỉ ngày: từ đúng 00:00 hôm sau.
  return entry.deadlineTime ? from < now.getTime() : from <= now.getTime();
}

/** Ngày hoàn thành (giờ VN) của việc đã đóng; chưa đóng / không rõ → null. */
export function closedDayOf(entry: Pick<MyWorkEntry, "status" | "closedAt">): Ymd | null {
  if (!isClosedStatus(entry.status) || !entry.closedAt) return null;
  const at = new Date(entry.closedAt);
  return Number.isNaN(at.getTime()) ? null : vnYmd(at);
}

const inside = (day: Ymd | null | undefined, range: PlanRange): boolean => !!day && day >= range.start && day <= range.end;

/**
 * Ngày việc được xếp vào trong khoảng (cột Tuần / ô Tháng), null = không thuộc khoảng:
 *  - hạn trong khoảng → ngày hạn;
 *  - đã đóng, ngày hoàn thành trong khoảng → ngày hoàn thành;
 *  - chế độ Ngày của hôm nay: việc chưa đóng hạn trước hôm nay (quá hạn) → hôm nay;
 *  - OGS-311 — chế độ Ngày của hôm nay: việc đang chờ đã tới ngày follow-up → hôm nay (nhãn "Follow-up").
 */
export function planDayOf(entry: Pick<MyWorkEntry, "status" | "deadline" | "closedAt" | "waiting">, range: PlanRange, view: PlanView, today: Ymd): Ymd | null {
  const deadline = entry.deadline;
  if (deadline && inside(deadline, range)) return deadline;
  if (isClosedStatus(entry.status)) {
    const closed = closedDayOf(entry);
    return closed && inside(closed, range) ? closed : null;
  }
  if (view === "day" && range.start === today && deadline && deadline < today) return today;
  if (view === "day" && range.start === today && waitingGroupOf(entry, today) === "followUp") return today;
  return null;
}

/** Việc của nhóm "Chưa có hạn" (chỉ ở Ngày): chưa đóng, không có hạn. */
export const isNoDeadlineEntry = (entry: Pick<MyWorkEntry, "status" | "deadline">): boolean => !isClosedStatus(entry.status) && !entry.deadline;

// ---------- Bộ lọc + đếm ----------

export interface PlanFilters {
  status: PlanStatus;
  /** Rỗng = mọi mức. */
  priorities: readonly PlanPriority[];
  /** null = mọi Không gian · "client" = mọi khách · "client:<id>" = 1 khách (OGS-187). */
  workspace: PlanSpaceKey | null;
  /** OGS-311: lọc "Chờ người khác" — chỉ việc chưa đóng đang chờ. Thiếu / false = không lọc. */
  waiting?: boolean;
}

export const DEFAULT_PLAN_FILTERS: PlanFilters = { status: "all", priorities: [], workspace: null };

/** Khớp lọc ưu tiên + Không gian (không xét ô trạng thái). */
export function matchesPlanFacets(entry: PlanEntry, filters: Pick<PlanFilters, "priorities" | "workspace" | "waiting">): boolean {
  if (filters.waiting && !isWaitingEntry(entry)) return false;
  if (filters.priorities.length > 0) {
    const level = planPriorityOf(entry.priority);
    if (level === null || !filters.priorities.includes(level)) return false;
  }
  return filters.workspace === null || spaceKeyMatches(spaceKeyOf(entry), filters.workspace);
}

/**
 * OGS-330: bộ lọc chung của danh sách chính, 4 ô số, tiến độ, cột Không gian (trừ ô Không gian — cột cần số của mọi dòng) và thẻ "Hạn trong 7
 * ngày tới": ưu tiên + Chờ người khác + Không gian + từ khoá tìm. `workspace: null` = không xét Không gian.
 */
export function planFacetKeep(filters: Pick<PlanFilters, "priorities" | "workspace" | "waiting">, search?: string): (entry: PlanEntry) => boolean {
  const query = normalizeSearch(search);
  return (entry) => matchesPlanFacets(entry, filters) && matchesSearch(entry, query);
}

/** OGS-270: việc thuộc danh sách mặc định (ô Tất cả) — không Đã hủy, người xem chưa lưu trữ. */
export const isDefaultListEntry = (entry: Pick<PlanEntry, "status" | "archived">): boolean => !entry.archived && entry.status !== "CANCELLED";

/** Việc thuộc ô trạng thái. Việc đã lưu trữ chỉ thuộc ô "Đã lưu trữ" (OGS-270). */
export function matchesPlanStatus(entry: PlanEntry, status: PlanStatus, now: Date): boolean {
  if (status === "archived") return entry.archived === true;
  if (entry.archived) return false;
  if (status === "all") return entry.status !== "CANCELLED";
  if (status === "cancelled") return entry.status === "CANCELLED";
  if (status === "done") return entry.status === "DONE";
  if (status === "open") return !isClosedStatus(entry.status);
  return isOverdueEntry(entry, now);
}

export interface PlanCounts {
  /** OGS-270: việc trong khoảng TRỪ Đã hủy và việc đã lưu trữ. */
  all: number;
  /** Chưa đóng (không gồm Đã hủy). */
  open: number;
  /** Chỉ Hoàn thành. */
  done: number;
  overdue: number;
  /** Đã hủy (chưa lưu trữ) — ô "Đã hủy" (OGS-270). */
  cancelled: number;
  /** Người xem đã lưu trữ (mọi trạng thái) — ô "Đã lưu trữ" (OGS-270). */
  archived: number;
}

export function planCounts(entries: readonly PlanEntry[], now: Date): PlanCounts {
  const counts: PlanCounts = { all: 0, open: 0, done: 0, overdue: 0, cancelled: 0, archived: 0 };
  for (const entry of entries) {
    if (entry.archived) {
      counts.archived += 1;
      continue;
    }
    if (entry.status === "CANCELLED") {
      counts.cancelled += 1;
      continue;
    }
    counts.all += 1;
    if (entry.status === "DONE") counts.done += 1;
    else {
      counts.open += 1;
      if (isOverdueEntry(entry, now)) counts.overdue += 1;
    }
  }
  return counts;
}

/** Tiến độ = Hoàn thành ÷ (Tất cả − Đã hủy) — OGS-270: ô Tất cả đã không gồm Đã hủy → Hoàn thành ÷ Tất cả (làm tròn xuống; mẫu 0 → 0%). */
export function planProgress(counts: PlanCounts): { done: number; total: number; percent: number } {
  const total = Math.max(0, counts.all);
  return { done: counts.done, total, percent: total === 0 ? 0 : Math.floor((counts.done * 100) / total) };
}

export interface PlanResult<E> {
  range: PlanRange;
  /** Việc trong khoảng, khớp đủ bộ lọc (cả ô trạng thái). */
  entries: E[];
  /** Ngày xếp của từng việc trong `entries` (cùng thứ tự). */
  days: Map<E, Ymd>;
  counts: PlanCounts;
  progress: { done: number; total: number; percent: number };
  /** Nhóm "Chưa có hạn" (chỉ Ngày; ô Tất cả / Chưa xong / Đã lưu trữ — ô khác → rỗng). */
  noDeadline: E[];
}

/**
 * Áp kế hoạch lên danh sách việc đã tải: khoảng → ưu tiên + Không gian + từ khoá tìm (đếm) → ô trạng thái (danh sách). `search` =
 * từ khoá ô Tìm việc (OGS-187 — tên + ghi chú, không dấu); thiếu / rỗng = không lọc.
 */
export function buildPlan<E extends PlanEntry>(
  entries: readonly E[],
  opts: { view: PlanView; anchor: Ymd; filters: PlanFilters; now: Date; search?: string },
): PlanResult<E> {
  const range = planRange(opts.view, opts.anchor);
  const today = vnYmd(opts.now);
  const keep = planFacetKeep(opts.filters, opts.search);
  const days = new Map<E, Ymd>();
  const inRangeEntries: E[] = [];
  for (const entry of entries) {
    if (!keep(entry)) continue;
    let day = planDayOf(entry, range, opts.view, today);
    // OGS-311: lọc "Chờ người khác" ở Ngày của hôm nay → mọi việc đang chờ có hạn (kể cả hạn xa) hiện ở hôm nay.
    if (day === null && opts.filters.waiting && opts.view === "day" && range.start === today && entry.deadline) day = today;
    if (day === null) continue;
    days.set(entry, day);
    inRangeEntries.push(entry);
  }
  const counts = planCounts(inRangeEntries, opts.now);
  const list = inRangeEntries.filter((e) => matchesPlanStatus(e, opts.filters.status, opts.now));
  const listed = new Map<E, Ymd>();
  for (const e of list) listed.set(e, days.get(e) as Ymd);
  // Nhóm "Chưa có hạn" theo cùng luật ô (việc đã lưu trữ chỉ ở ô Đã lưu trữ — OGS-270).
  const status = opts.filters.status;
  const noDeadline =
    opts.view === "day" && (status === "all" || status === "open" || status === "archived")
      ? // OGS-311: việc chưa có hạn đã vào hôm nay (tới ngày follow-up) không lặp lại ở "Chưa có hạn".
        entries.filter((e) => isNoDeadlineEntry(e) && !days.has(e) && keep(e) && matchesPlanStatus(e, status, opts.now))
      : [];
  return { range, entries: list, days: listed, counts, progress: planProgress(counts), noDeadline };
}

/**
 * OGS-307: số trên các ô trạng thái của máy tính. Chế độ Ngày: ô "Tất cả" cộng thêm việc chưa có hạn của ô Tất cả (không Đã hủy, chưa lưu
 * trữ) — 4 khối FIN / Client / People / OS để việc chưa có hạn ở cuối khối, nên tổng 4 khối phải bằng số trên ô. Tính theo cùng lọc ưu tiên /
 * Không gian / tìm như `buildPlan`, KHÔNG theo ô đang chọn (đang ở ô khác vẫn ra đúng số). Tuần / Tháng giữ `planCounts`.
 * OGS-330: Ngày — ô "Chưa xong" cũng cộng việc chưa có hạn (bấm ô này danh sách có nhóm "Chưa có hạn") → Tất cả = Chưa xong + Hoàn thành.
 * Màn máy tính tính tiến độ bằng planProgress(số này) để khớp ô Tất cả.
 */
export function planCellCounts<E extends PlanEntry>(
  entries: readonly E[],
  opts: { view: PlanView; anchor: Ymd; filters: PlanFilters; now: Date; search?: string },
): PlanCounts {
  const base = buildPlan(entries, { ...opts, filters: { ...opts.filters, status: "all" } });
  if (opts.view !== "day") return base.counts;
  return { ...base.counts, all: base.counts.all + base.noDeadline.length, open: base.counts.open + base.noDeadline.length };
}

/**
 * Số việc trong kỳ của từng Không gian (cột trái — OGS-187): KHÔNG theo ô Không gian / ô trạng thái — bấm 1 dòng thì ô Tất cả bằng đúng số
 * của dòng (OGS-270: nên cũng bỏ việc Đã hủy + việc đã lưu trữ). OGS-330: cùng tập việc với danh sách chính — theo ưu tiên + Chờ người khác +
 * từ khoá tìm; chế độ Ngày: việc chưa có hạn tính vào dòng Không gian của nó (khớp ô Tất cả). `total` = "Tất cả dự án".
 */
export function spaceCounts(
  entries: readonly PlanEntry[],
  opts: { view: PlanView; anchor: Ymd; now: Date; priorities: readonly PlanPriority[]; waiting?: boolean; search?: string },
): { total: number; byKey: Map<PlanSpaceKey, number> } {
  const range = planRange(opts.view, opts.anchor);
  const today = vnYmd(opts.now);
  const keep = planFacetKeep({ priorities: opts.priorities, workspace: null, waiting: opts.waiting }, opts.search);
  const byKey = new Map<PlanSpaceKey, number>();
  let total = 0;
  for (const entry of entries) {
    if (!keep(entry) || !isDefaultListEntry(entry)) continue;
    let inRange = planDayOf(entry, range, opts.view, today) !== null;
    // Như buildPlan: lọc "Chờ người khác" ở Ngày của hôm nay kéo việc đang chờ có hạn xa vào hôm nay.
    if (!inRange && opts.waiting && opts.view === "day" && range.start === today && entry.deadline) inRange = true;
    if (!inRange && !(opts.view === "day" && isNoDeadlineEntry(entry))) continue;
    total += 1;
    const key = spaceKeyOf(entry);
    byKey.set(key, (byKey.get(key) ?? 0) + 1);
  }
  return { total, byKey };
}

/** Số của 1 dòng Không gian (dòng "client" chung = mọi khách). */
export function spaceCountOf(counts: ReadonlyMap<PlanSpaceKey, number>, key: PlanSpaceKey): number {
  let n = 0;
  for (const [k, v] of counts) if (spaceKeyMatches(k, key)) n += v;
  return n;
}

/** Gom việc theo ngày xếp (giữ thứ tự trong ngày). */
export function groupByDay<E>(entries: readonly E[], days: ReadonlyMap<E, Ymd>): Map<Ymd, E[]> {
  const out = new Map<Ymd, E[]>();
  for (const entry of entries) {
    const day = days.get(entry);
    if (!day) continue;
    const list = out.get(day);
    if (list) list.push(entry);
    else out.set(day, [entry]);
  }
  return out;
}

/** Ô lịch tháng: tối đa `max` tên việc, phần còn lại "+N". */
export function cellPreview<E>(entries: readonly E[], max = 3): { shown: E[]; more: number } {
  return { shown: entries.slice(0, max), more: Math.max(0, entries.length - max) };
}

// ---------- Tham số (URL trang + GET /api/v1/tasks) ----------

export interface PlanQuery {
  scope: MyWorkScope;
  view: PlanView;
  from: Ymd;
  status: PlanStatus;
  priorities: PlanPriority[];
  workspace: PlanSpaceKey | null;
}

export const PLAN_QUERY_MSG = {
  scope: "Tham số scope không hợp lệ (mine | team | company)",
  view: "Tham số view không hợp lệ (day | week | month)",
  from: "Tham số from phải là ngày YYYY-MM-DD",
  status: "Tham số status không hợp lệ (all | open | done | overdue | cancelled | archived)",
  priority: "Tham số priority không hợp lệ (P0, P1, P2 — cách nhau bằng dấu phẩy)",
  workspace: "Tham số workspace không hợp lệ (business | ai_os | client | finance_legal | people | general | client:<id khách>)",
  unknown: "Tham số không hỗ trợ: {name}",
} as const;

const API_PARAMS: readonly string[] = ["scope", "view", "from", "status", "priority", "workspace"];

type RawParams = Readonly<Record<string, string | null | undefined>>;

const blank = (v: string | null | undefined): v is null | undefined | "" => v === null || v === undefined || v.trim() === "";

function parsePriorities(raw: string): PlanPriority[] | null {
  const parts = raw.split(",").map((p) => p.trim().toUpperCase()).filter(Boolean);
  if (parts.some((p) => !isPlanPriority(p))) return null;
  return PLAN_PRIORITIES.filter((p) => parts.includes(p));
}

/**
 * Tham số GET /api/v1/tasks — sai → lỗi (route trả 422). Thiếu: scope = mine, view = day, from = hôm nay, status = all, priority = mọi
 * mức, workspace = mọi Không gian. Tham số lạ → lỗi (không âm thầm bỏ qua).
 */
export function parsePlanApiQuery(params: RawParams, today: Ymd): { query: PlanQuery } | { error: string } {
  for (const name of Object.keys(params)) if (!API_PARAMS.includes(name)) return { error: PLAN_QUERY_MSG.unknown.replace("{name}", name) };
  const { scope, view, from, status, priority, workspace } = params;
  if (!blank(scope) && !isMyWorkScope(scope)) return { error: PLAN_QUERY_MSG.scope };
  if (!blank(view) && !isPlanView(view)) return { error: PLAN_QUERY_MSG.view };
  if (!blank(from) && !isYmd(from)) return { error: PLAN_QUERY_MSG.from };
  if (!blank(status) && !isPlanStatus(status)) return { error: PLAN_QUERY_MSG.status };
  if (!blank(workspace) && !isPlanWorkspace(workspace)) return { error: PLAN_QUERY_MSG.workspace };
  const priorities = blank(priority) ? [] : parsePriorities(priority);
  if (priorities === null) return { error: PLAN_QUERY_MSG.priority };
  return {
    query: {
      scope: blank(scope) ? "mine" : (scope as MyWorkScope),
      view: blank(view) ? "day" : (view as PlanView),
      from: blank(from) ? today : from,
      status: blank(status) ? "all" : (status as PlanStatus),
      priorities,
      workspace: blank(workspace) ? null : (workspace as PlanSpaceKey),
    },
  };
}

/** Trạng thái màn lưu trên URL (?plan=&date=&status=&priority=&ws=&scope=) — giá trị lạ → bỏ (dùng mặc định / đã lưu). */
export interface PlanUrlState {
  view?: MyWorkView;
  date?: Ymd;
  status?: PlanStatus;
  priorities?: PlanPriority[];
  workspace?: PlanSpaceKey | null;
  scope?: MyWorkScope;
  /** OGS-311: ?wait=1 — lọc "Chờ người khác". */
  waiting?: boolean;
  /** OGS-309: ?groupBy= */
  groupBy?: MyWorkGroupBy;
}

const first = (v: string | readonly string[] | null | undefined): string | undefined =>
  Array.isArray(v) ? (v[0] as string | undefined) : ((v as string | null | undefined) ?? undefined);

/** Đọc trạng thái màn từ URL (trang hoặc URLSearchParams). Chỉ trả khoá có giá trị hợp lệ. */
export function planStateFromParams(get: (name: string) => string | readonly string[] | null | undefined): PlanUrlState {
  const state: PlanUrlState = {};
  const view = first(get("plan"));
  if (isMyWorkView(view)) state.view = view;
  // OGS-351: link cũ ?plan=focus → Ngày.
  else if (isLegacyFocusView(view)) state.view = "day";
  const date = first(get("date"));
  if (isYmd(date)) state.date = date;
  const status = first(get("status"));
  if (isPlanStatus(status)) state.status = status;
  const priority = first(get("priority"));
  if (priority !== undefined) {
    const parsed = priority === "" ? [] : parsePriorities(priority);
    if (parsed) state.priorities = parsed;
  }
  const ws = first(get("ws"));
  if (ws !== undefined) {
    if (ws === "" || ws === "all") state.workspace = null;
    else if (isPlanWorkspace(ws)) state.workspace = ws;
  }
  const scope = first(get("scope"));
  if (isMyWorkScope(scope)) state.scope = scope;
  const wait = first(get("wait"));
  if (wait === "1") state.waiting = true;
  else if (wait === "0") state.waiting = false;
  const groupBy = first(get("groupBy"));
  if (isMyWorkGroupBy(groupBy)) state.groupBy = groupBy;
  return state;
}

/** Ghi trạng thái màn vào URL (giữ các tham số khác như ?view=tasks). Mặc định thì bỏ khoá cho URL gọn. */
export function writePlanParams(
  params: URLSearchParams,
  state: { view: MyWorkView; date: Ymd; today: Ymd; filters: PlanFilters; scope: MyWorkScope; groupBy?: MyWorkGroupBy },
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set("plan", state.view);
  if (state.date === state.today) next.delete("date");
  else next.set("date", state.date);
  if (state.filters.status === "all") next.delete("status");
  else next.set("status", state.filters.status);
  if (state.filters.priorities.length === 0) next.delete("priority");
  else next.set("priority", state.filters.priorities.join(","));
  if (state.filters.workspace === null) next.delete("ws");
  else next.set("ws", state.filters.workspace);
  if (state.scope === "mine") next.delete("scope");
  else next.set("scope", state.scope);
  if (state.filters.waiting) next.set("wait", "1");
  else next.delete("wait");
  if (!state.groupBy || state.groupBy === DEFAULT_GROUP_BY) next.delete("groupBy");
  else next.set("groupBy", state.groupBy);
  return next;
}

// ---------- Lưu trong trình duyệt ----------

/** OGS-318: đổi khoá (v1 → v3) — mọi người mở lại trang Công việc V3 với mặc định mới (Hôm nay · Của tôi · Nhóm theo PIC). */
export const MY_PLAN_PREFS_KEY = "ogs.myTasks.plan.v3";

export interface MyPlanPrefs {
  scope: MyWorkScope;
  view: MyWorkView;
  filters: PlanFilters;
  /** OGS-309: "Nhóm theo" (nhớ cả khi đang ở Của tôi — quay lại Team / Toàn công ty vẫn giữ). */
  groupBy: MyWorkGroupBy;
}

/**
 * Đọc lựa chọn đã lưu (JSON bất kỳ). Phạm vi không còn được phép → "Của tôi"; giá trị lạ → mặc định. OGS-330: lọc ưu tiên đã lưu (bản cũ)
 * bỏ qua — mở trang luôn bật đủ P0 / P1 / P2.
 */
export function parsePlanPrefs(raw: unknown, allowed: readonly MyWorkScope[]): MyPlanPrefs {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const f = obj.filters && typeof obj.filters === "object" ? (obj.filters as Record<string, unknown>) : {};
  return {
    scope: isMyWorkScope(obj.scope) && allowed.includes(obj.scope) ? obj.scope : "mine",
    // OGS-351: Focus đã lưu (bản cũ) → Ngày (màn ghi đè lựa chọn đã lưu khi đọc thấy — hasLegacyFocusPrefs).
    view: isMyWorkView(obj.view) ? obj.view : "day",
    filters: {
      status: isPlanStatus(f.status) ? f.status : "all",
      priorities: [],
      workspace: isPlanWorkspace(f.workspace) ? f.workspace : null,
      ...(f.waiting === true ? { waiting: true } : {}),
    },
    groupBy: isMyWorkGroupBy(obj.groupBy) ? obj.groupBy : DEFAULT_GROUP_BY,
  };
}

/** OGS-351: lựa chọn đã lưu còn chế độ Focus cũ → màn ghi lại bản đã đọc (Focus thành Ngày) để xoá lựa chọn cũ. */
export function hasLegacyFocusPrefs(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && isLegacyFocusView((raw as Record<string, unknown>).view);
}

/** OGS-330: lựa chọn ghi vào trình duyệt — bỏ lọc ưu tiên (chỉ giữ trong lúc xem + trên URL). */
export function planPrefsToSave(prefs: MyPlanPrefs): MyPlanPrefs {
  return { ...prefs, filters: { ...prefs.filters, priorities: [] } };
}

/** Ghép: URL thắng, thiếu thì lấy đã lưu. Phạm vi trên URL không được phép → đã lưu. */
export function mergePlanState(url: PlanUrlState, saved: MyPlanPrefs, allowed: readonly MyWorkScope[]): MyPlanPrefs {
  return {
    scope: url.scope && allowed.includes(url.scope) ? url.scope : saved.scope,
    view: url.view ?? saved.view,
    filters: {
      status: url.status ?? saved.filters.status,
      priorities: url.priorities ?? saved.filters.priorities,
      workspace: url.workspace !== undefined ? url.workspace : saved.filters.workspace,
      ...((url.waiting ?? saved.filters.waiting) ? { waiting: true } : {}),
    },
    groupBy: url.groupBy ?? saved.groupBy,
  };
}

/** URL có ghi trạng thái màn không (có thì không lấy lựa chọn đã lưu đè lên). */
export const hasPlanState = (url: PlanUrlState): boolean => Object.keys(url).length > 0;

// ---------- Dữ liệu trả về của GET /api/v1/tasks (snake_case) ----------

function entryDto(entry: MyWorkEntry, now: Date, day: Ymd | null): Record<string, unknown> {
  return {
    id: entry.id,
    kind: entry.kind === "item" ? "task" : "subtask",
    code: entry.key,
    title: entry.title,
    status: entry.status,
    priority: entry.priority,
    priority_level: planPriorityOf(entry.priority),
    workspace: entry.workspace ?? null,
    // OGS-187: Không gian của việc (dòng cột trái) — "client:<id khách>" cho việc khách, kể cả việc FIN gắn khách.
    space_key: spaceKeyOf(entry),
    fin: isFinClientEntry(entry),
    space: entry.space,
    parent: entry.kind === "subtask" ? entry.parent : null,
    work_item_id: entry.workItemId,
    project: entry.project,
    client: entry.customer,
    pic: entry.assignee,
    due_date: entry.deadline,
    due_time: entry.deadlineTime ?? null,
    overdue: isOverdueEntry(entry, now),
    closed_at: entry.closedAt ?? null,
    // OGS-270: người gọi đã lưu trữ việc này (riêng từng người).
    archived: entry.archived === true,
    day,
  };
}

/** Kết quả kế hoạch → JSON của GET /api/v1/tasks. */
export function planApiDto(query: PlanQuery, result: PlanResult<MyWorkEntry>, now: Date, capped: boolean): Record<string, unknown> {
  return {
    scope: query.scope,
    view: query.view,
    from: query.from,
    range: result.range,
    status: query.status,
    priority: query.priorities,
    workspace: query.workspace,
    counts: result.counts,
    progress: result.progress,
    tasks: result.entries.map((e) => entryDto(e, now, result.days.get(e) ?? null)),
    no_deadline: result.noDeadline.map((e) => entryDto(e, now, null)),
    capped,
  };
}
