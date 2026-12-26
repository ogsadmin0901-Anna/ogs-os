// Tab "Tasks Performance" của Tổng quan CEO (OGS-191) — luật THUẦN (không db): bộ lọc trên URL, tập việc của kỳ, mốc hoàn thành,
// Trễ hạn / Đúng hạn, 4 thẻ, hiệu suất theo người, 3 bảng, 4 thẻ Agent, link "Mở trong Công việc". Test: ceo-tasks-model.test.ts.
//  - Tập việc của kỳ: việc chính (WorkItem — việc con là bảng Subtask riêng nên không vào), có hạn nằm trong tháng chọn (giờ VN), không
//    Huỷ; lọc Khách nếu có chọn ("Nội bộ" = việc không gắn khách). Khách của việc = khách trực tiếp, không có thì khách gắn sớm nhất qua
//    bảng nối (đúng cách màn Công việc đang hiện — src/lib/my-work.ts).
//  - Việc Agent (người làm là tài khoản Agent — OGS-118) tách riêng: không vào 4 thẻ, không vào biểu đồ người.
//  - Mốc hoàn thành: việc đi qua Chờ duyệt → lúc nộp duyệt (lần nộp dẫn tới Hoàn thành); không qua duyệt → lúc chuyển Hoàn thành.
//  - Hạn chỉ có ngày = hết 23:59:59 ngày đó, giờ VN.
//  - Mẫu số = 0 → null (giao diện hiện "Chưa có", không hiện 0%).
//  - OGS-240 (Anna bổ sung 24/12): kỳ = 1 tháng ("YYYY-MM", ?month=) hoặc cả năm ("YYYY", ?year= — mọi tháng của năm), cùng kiểu lọc
//    Năm + Tháng với tab Điều hành. Cả năm: việc có hạn trong năm. Mở tab lần đầu vẫn là tháng hiện tại.

import { addDays, calendarWeekStart, vnToday, weekRange, VN_OFFSET_MS, type Ymd } from "@/lib/calendar-time";
import { AI_STATES } from "@/lib/agent/pipeline";
import type { WorkStageKey } from "@/lib/work-stage-model";
import { clampPeriod, isYear, periodBounds } from "@/lib/ceo/ceo-ops-model";

// ---------- Bộ lọc trên URL ----------

/** Giá trị ô Khách = "Nội bộ" (việc không gắn khách). */
export const CEO_TASKS_INTERNAL = "internal";
/** Số dòng tối đa mỗi bảng. */
export const CEO_TASKS_TABLE_MAX = 50;
/** Trần số việc đọc 1 lần (an toàn bộ nhớ) — vượt thì ghi cảnh báo ở máy chủ. */
export const CEO_TASKS_CAP = 5000;

export type YearMonth = string;

export interface CeoTasksQuery {
  /** Kỳ theo giờ VN: "YYYY-MM" (1 tháng) hoặc "YYYY" (cả năm — OGS-240). */
  month: string;
  /** "" = Tất cả · "internal" = Nội bộ · id khách. */
  customer: string;
}

type RawValue = string | string[] | undefined;
const first = (v: RawValue): string | undefined => (Array.isArray(v) ? v[0] : v);

export const isYearMonth = (value: unknown): value is YearMonth =>
  typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Tháng chứa ngày `ymd`. */
export const monthOf = (ymd: Ymd): YearMonth => ymd.slice(0, 7);

const ID_RE = /^[a-z0-9]{1,30}$/i;

/**
 * Đọc bộ lọc từ URL (?month=YYYY-MM | ?year=YYYY &customer=). Có tháng hợp lệ → tháng đó; không có mà có năm → cả năm. Giá trị lạ →
 * mặc định (tháng hiện tại giờ VN, Khách = Tất cả).
 */
export function parseCeoTasksQuery(params: Record<string, RawValue>, today: Ymd): CeoTasksQuery {
  const month = first(params.month);
  const year = (first(params.year) ?? "").trim();
  const customer = (first(params.customer) ?? "").trim();
  return {
    // OGS-286: kỳ trước 2026 (link cũ) → kỳ đầu tiên hợp lệ.
    month: clampPeriod(isYearMonth(month) ? month : isYear(year) ? year : monthOf(today)),
    customer: customer === CEO_TASKS_INTERNAL || ID_RE.test(customer) ? customer : "",
  };
}

/** Link của tab với bộ lọc (mặc định thì bỏ khoá cho URL gọn). */
export function ceoTasksHref(query: CeoTasksQuery, today: Ymd): string {
  const sp = new URLSearchParams({ tab: "tasks" });
  if (isYear(query.month)) sp.set("year", query.month);
  else if (query.month !== monthOf(today)) sp.set("month", query.month);
  if (query.customer) sp.set("customer", query.customer);
  return `/ceo?${sp.toString()}`;
}

/** Ngày đầu / cuối tháng. */
export function monthBounds(month: YearMonth): { from: Ymd; to: Ymd } {
  const [y, m] = month.split("-").map(Number);
  const from = `${month}-01`;
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from, to: addDays(nextMonth, -1) };
}

/** Tháng trước / sau (bấm ‹ ›). */
export function shiftMonth(month: YearMonth, delta: number): YearMonth {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** Khoảng thời điểm của tháng theo giờ VN: [00:00 ngày 1, 00:00 ngày 1 tháng sau). */
export function monthInstantRange(month: YearMonth): { start: Date; end: Date } {
  const { from, to } = monthBounds(month);
  return { start: vnMidnight(from), end: vnMidnight(addDays(to, 1)) };
}

/** Khoảng thời điểm của kỳ (tháng hoặc cả năm) theo giờ VN: [00:00 ngày đầu kỳ, 00:00 ngày sau kỳ). */
export function periodInstantRange(period: string): { start: Date; end: Date } {
  const { from, to } = periodBounds(period);
  return { start: vnMidnight(from), end: vnMidnight(addDays(to, 1)) };
}

const vnMidnight = (ymd: Ymd): Date => new Date(new Date(`${ymd}T00:00:00.000Z`).getTime() - VN_OFFSET_MS);

/** Ngày lịch VN của 1 thời điểm. */
export const vnYmdOfInstant = (instant: Date): Ymd => new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

// ---------- Hạn ----------

const toDate = (v: Date | string | null | undefined): Date | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Hạn thật: "Hạn (ngày giờ)" nếu có; không thì ngày hạn (cột @db.Date = UTC-midnight của ngày lịch) lúc hết 23:59:59.999 giờ VN.
 * null = không có hạn.
 */
export function dueInstant(task: { deadline?: Date | string | null; deadlineAt?: Date | string | null }): Date | null {
  const at = toDate(task.deadlineAt);
  if (at) return at;
  const day = toDate(task.deadline);
  if (!day) return null;
  const ymd = day.toISOString().slice(0, 10);
  return new Date(vnMidnight(addDays(ymd, 1)).getTime() - 1);
}

/** "22/12/2026" hoặc "22/12/2026 17:00" (có giờ) — giờ VN. */
export function formatDueVn(due: Date | string, hasTime: boolean): string {
  const d = new Date(new Date(due).getTime() + VN_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const date = `${dd}/${mm}/${d.getUTCFullYear()}`;
  if (!hasTime) return date;
  return `${date} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// ---------- Khách ----------

/** Khách của việc: trực tiếp, không có thì khách gắn sớm nhất qua bảng nối (như màn Công việc). */
export function taskCustomerId(row: { customerId: string | null; linkedCustomerIds?: readonly string[] | null }): string | null {
  return row.customerId ?? row.linkedCustomerIds?.[0] ?? null;
}

/** Việc có khớp ô Khách không ("" = Tất cả, "internal" = không gắn khách). */
export function matchesCustomer(customerId: string | null, filter: string): boolean {
  if (!filter) return true;
  if (filter === CEO_TASKS_INTERNAL) return customerId === null;
  return customerId === filter;
}

// ---------- Mốc hoàn thành ----------

export interface StatusChange {
  /** Trạng thái trước (null = không ghi). */
  from: string | null;
  to: string;
  at: Date;
}

/**
 * Mốc hoàn thành của việc (null = chưa có mốc):
 *  - Hoàn thành: lần chuyển sang Hoàn thành gần nhất; nếu đi từ Chờ duyệt → lần nộp duyệt gần nhất trước đó (lần nộp được duyệt).
 *  - Chờ duyệt: lần nộp duyệt gần nhất (đã nộp — không bị tính trễ vì chờ duyệt).
 *  - Trạng thái khác: null (bị trả sửa thì lần nộp cũ không còn tính).
 * Không có lịch sử (dữ liệu cũ): dùng `fallback` (giờ cập nhật cuối của việc).
 */
export function completionMark(status: string, changes: readonly StatusChange[], fallback: Date | null): Date | null {
  if (status !== "DONE" && status !== "IN_REVIEW") return null;
  const sorted = [...changes].sort((a, b) => a.at.getTime() - b.at.getTime());
  const lastIndexOf = (to: string, before = sorted.length) => {
    for (let i = before - 1; i >= 0; i--) if (sorted[i].to === to) return i;
    return -1;
  };
  if (status === "IN_REVIEW") {
    const i = lastIndexOf("IN_REVIEW");
    return i >= 0 ? sorted[i].at : fallback;
  }
  const doneIdx = lastIndexOf("DONE");
  if (doneIdx < 0) return fallback;
  const done = sorted[doneIdx];
  const prev = doneIdx > 0 ? sorted[doneIdx - 1] : null;
  const cameFromReview = done.from === "IN_REVIEW" || (done.from === null && prev?.to === "IN_REVIEW");
  if (cameFromReview) {
    const submitIdx = lastIndexOf("IN_REVIEW", doneIdx);
    if (submitIdx >= 0) return sorted[submitIdx].at;
  }
  return done.at;
}

// ---------- Tập việc của kỳ ----------

export interface CeoTaskFact {
  id: string;
  status: string;
  assigneeId: string | null;
  /** Hạn thật (đã tính theo dueInstant). */
  due: Date | null;
  customerId: string | null;
  /** Mốc hoàn thành (completionMark). */
  mark: Date | null;
}

/** Trạng thái không tính (Huỷ). Việc "Đã bỏ" (đề xuất PO bị bỏ) đã loại ở truy vấn (visibleWorkWhere). */
const EXCLUDED_STATUSES: ReadonlySet<string> = new Set(["CANCELLED"]);

/** Hạn có nằm trong tháng (giờ VN) không. */
export const dueInMonth = (due: Date, month: YearMonth): boolean => monthOf(vnYmdOfInstant(due)) === month;

/** Hạn có nằm trong kỳ (tháng, hoặc cả năm — OGS-240) không, theo giờ VN. */
export const dueInPeriod = (due: Date, period: string): boolean =>
  isYear(period) ? vnYmdOfInstant(due).startsWith(`${period}-`) : dueInMonth(due, period);

/**
 * Tách tập việc của kỳ: có hạn trong tháng, không Huỷ, khớp ô Khách → việc của Người (`people`) và việc của Agent (`agent`).
 * Giữ nguyên thứ tự đầu vào.
 */
export function splitPeriodSet<T extends CeoTaskFact>(
  rows: readonly T[],
  query: CeoTasksQuery,
  agentIds: ReadonlySet<string>,
): { people: T[]; agent: T[] } {
  const people: T[] = [];
  const agent: T[] = [];
  for (const r of rows) {
    if (!r.due || EXCLUDED_STATUSES.has(r.status)) continue;
    if (!dueInPeriod(r.due, query.month)) continue;
    if (!matchesCustomer(r.customerId, query.customer)) continue;
    if (r.assigneeId && agentIds.has(r.assigneeId)) agent.push(r);
    else people.push(r);
  }
  return { people, agent };
}

/** Trễ hạn: có mốc và mốc > hạn; hoặc chưa có mốc mà hiện tại đã quá hạn. */
export function isLate(fact: Pick<CeoTaskFact, "due" | "mark">, now: Date): boolean {
  if (!fact.due) return false;
  if (fact.mark) return fact.mark.getTime() > fact.due.getTime();
  return now.getTime() > fact.due.getTime();
}

/** Đúng hạn: Hoàn thành và mốc ≤ hạn. */
export function isOnTime(fact: Pick<CeoTaskFact, "status" | "due" | "mark">): boolean {
  return fact.status === "DONE" && !!fact.due && !!fact.mark && fact.mark.getTime() <= fact.due.getTime();
}

/** % làm tròn số nguyên; mẫu số 0 → null ("Chưa có"). */
export function pctOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

export interface CeoTasksCards {
  total: number;
  completed: number;
  completedPct: number | null;
  late: number;
  latePct: number | null;
  onTime: number;
  /** % trên việc đã hoàn thành. */
  onTimePct: number | null;
}

/** 4 thẻ (chỉ việc của Người). */
export function summarizeCards(people: readonly CeoTaskFact[], now: Date): CeoTasksCards {
  const total = people.length;
  let completed = 0;
  let late = 0;
  let onTime = 0;
  for (const f of people) {
    if (f.status === "DONE") completed += 1;
    if (isLate(f, now)) late += 1;
    if (isOnTime(f)) onTime += 1;
  }
  return {
    total,
    completed,
    completedPct: pctOf(completed, total),
    late,
    latePct: pctOf(late, total),
    onTime,
    onTimePct: pctOf(onTime, completed),
  };
}

export interface PersonPerformance {
  userId: string;
  name: string;
  total: number;
  completed: number;
  late: number;
}

/**
 * Hiệu suất theo người làm (chỉ việc của Người): chỉ người có ≥ 1 việc; việc chưa có người làm không vào. Xếp Tổng giảm dần, rồi tên.
 * Tài khoản đã khoá vẫn hiện (tên lấy từ `names`; thiếu → "?").
 */
export function performanceByPerson(people: readonly CeoTaskFact[], names: ReadonlyMap<string, string>, now: Date): PersonPerformance[] {
  const map = new Map<string, PersonPerformance>();
  for (const f of people) {
    if (!f.assigneeId) continue;
    const p = map.get(f.assigneeId) ?? { userId: f.assigneeId, name: names.get(f.assigneeId) ?? "?", total: 0, completed: 0, late: 0 };
    p.total += 1;
    if (f.status === "DONE") p.completed += 1;
    if (isLate(f, now)) p.late += 1;
    map.set(f.assigneeId, p);
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "vi") || a.userId.localeCompare(b.userId));
}

/** Xếp theo Hạn tăng dần (rồi id), cắt tối đa `max` dòng; trả kèm tổng số dòng. */
export function tableSlice<T extends Pick<CeoTaskFact, "id" | "due">>(rows: readonly T[], max = CEO_TASKS_TABLE_MAX): { rows: T[]; total: number } {
  const sorted = [...rows].sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) || a.id.localeCompare(b.id));
  return { rows: sorted.slice(0, max), total: rows.length };
}

// ---------- 4 thẻ Agent ----------

export interface AgentTaskFact {
  id: string;
  status: string;
  customerId: string | null;
  /** Nhãn ai:* hiện tại (null = không ở dây chuyền). */
  aiState: string | null;
  /** Giai đoạn tính từ nhãn (work-stage-model) — null = việc thường. */
  stage: WorkStageKey | null;
  /** Lần chuyển sang Hoàn thành gần nhất. */
  doneAt: Date | null;
}

export interface AgentCards {
  /** Dev đang code. */
  doing: number;
  /** Đang review / test (các bước kiểm của agent / người test). */
  checking: number;
  /** PR chờ người duyệt code. */
  codeReview: number;
  /** Chuyển Hoàn thành trong tuần hiện tại (T2 → CN, giờ VN). */
  releasedThisWeek: number;
}

/** Khoảng tuần hiện tại (T2 00:00 → T2 tuần sau 00:00, giờ VN). */
export function currentWeekRange(now: Date): { from: Date; to: Date } {
  return weekRange(calendarWeekStart(vnToday(now)));
}

/**
 * 4 thẻ Agent — số HIỆN TẠI, không theo Tháng; vẫn theo ô Khách. Đang làm / Chờ kiểm / Chờ CEO duyệt code chỉ đếm việc chưa đóng.
 *  - Đang làm = giai đoạn "doing" (ai:dang-code) · Chờ kiểm = giai đoạn "checking" (review / UI-UX / tester / chờ test / bước agent)
 *  - Chờ CEO duyệt code = nhãn ai:cho-duyet-code · Đã phát hành tuần này = trạng thái Hoàn thành, chuyển Hoàn thành trong tuần.
 */
export function summarizeAgentCards(rows: readonly AgentTaskFact[], customer: string, now: Date): AgentCards {
  const week = currentWeekRange(now);
  const out: AgentCards = { doing: 0, checking: 0, codeReview: 0, releasedThisWeek: 0 };
  for (const r of rows) {
    if (!matchesCustomer(r.customerId, customer)) continue;
    if (r.status === "DONE") {
      if (r.doneAt && r.doneAt.getTime() >= week.from.getTime() && r.doneAt.getTime() < week.to.getTime()) out.releasedThisWeek += 1;
      continue;
    }
    if (r.status === "CANCELLED") continue;
    if (r.aiState === AI_STATES.CODE_REVIEW) out.codeReview += 1;
    else if (r.stage === "doing") out.doing += 1;
    else if (r.stage === "checking") out.checking += 1;
  }
  return out;
}

// ---------- Mở trong Công việc ----------

export type CeoTasksTable = "mine" | "team" | "agent";

/**
 * Link "Mở trong Công việc" (/calendar?view=tasks) với bộ lọc đặt sẵn: Việc của tôi → phạm vi Của tôi; Việc nhóm → Toàn công ty;
 * Việc Agent → Toàn công ty + nhóm Agent AI. `kind` đặt bộ chuyển Người / Agent AI (màn My Tasks đọc rồi bỏ khỏi URL).
 */
export function openInTasksHref(table: CeoTasksTable): string {
  const sp = new URLSearchParams({ view: "tasks", scope: table === "mine" ? "mine" : "company", kind: table === "agent" ? "agent" : "people" });
  return `/calendar?${sp.toString()}`;
}

// ---------- Dữ liệu gửi xuống giao diện ----------

/** 1 dòng bảng gửi xuống giao diện (đã định dạng — không gửi gì ngoài cột của bảng). */
export interface CeoTaskRowView {
  id: string;
  code: string;
  title: string;
  href: string | null;
  /** Người làm (Người phụ trách ở bảng nhóm / Agent ở bảng Agent); null = chưa có. */
  assigneeName: string | null;
  /** Dự án / khách của việc; null = "—". */
  context: string | null;
  /** Hạn giờ VN đã định dạng. */
  due: string;
  status: string;
  /** Người duyệt cấp 1 (OGS-172); null = "—". */
  reviewerName: string | null;
  /** Giai đoạn (bảng Agent); null = "—". */
  stage: WorkStageKey | null;
}

export interface CeoTasksTableView {
  rows: CeoTaskRowView[];
  /** Tổng số dòng trước khi cắt 50. */
  total: number;
}

export interface CeoTasksData {
  cards: CeoTasksCards;
  people: PersonPerformance[];
  mine: CeoTasksTableView;
  team: CeoTasksTableView;
  agent: CeoTasksTableView;
  agentCards: AgentCards;
}

export interface CeoCustomerOption {
  id: string;
  name: string;
  code: string | null;
}
