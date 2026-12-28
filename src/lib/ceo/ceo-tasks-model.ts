// Tab "Hiệu suất công việc" của Tổng quan CEO (OGS-191 → OGS-342 theo mockup) — luật THUẦN (không db): tập việc, mốc hoàn thành,
// Trễ hạn / Đúng hạn, hiệu suất theo người (cảnh báo tab AI — OGS-192), 4 thẻ Agent, và (OGS-342) HÀM LỌC CHUNG của tab ↔ trang Công việc
// (matchesCeoLink + tham số link). Test: ceo-tasks-model.test.ts.
//  - Tập việc của kỳ: việc chính (WorkItem — việc con là bảng Subtask riêng nên không vào), có hạn nằm trong tháng chọn (giờ VN), không
//    Huỷ; lọc Khách nếu có chọn ("Nội bộ" = việc không gắn khách). Khách của việc = khách trực tiếp, không có thì khách gắn sớm nhất qua
//    bảng nối (đúng cách màn Công việc đang hiện — src/lib/my-work.ts).
//  - Việc Agent (người làm là tài khoản Agent — OGS-118) tách riêng: không vào 4 thẻ, không vào biểu đồ người.
//  - Mốc hoàn thành: việc đi qua Chờ duyệt → lúc nộp duyệt (lần nộp dẫn tới Hoàn thành); không qua duyệt → lúc chuyển Hoàn thành.
//  - Hạn chỉ có ngày = hết 23:59:59 ngày đó, giờ VN.
//  - Mẫu số = 0 → null (giao diện hiện "Chưa có", không hiện 0%).
//  - OGS-240: kỳ "YYYY-MM" / "YYYY" (CeoTasksQuery, splitPeriodSet) — nay chỉ còn cảnh báo trễ hạn của tab AI dùng. OGS-342: tab dùng bộ
//    chọn kỳ chung (?ky=); link cũ ?month= / ?year= của tab chuyển sang ?ky= (legacyTasksKy).

import { addDays, calendarWeekStart, isYmd, vnToday, weekRange, VN_OFFSET_MS, type Ymd } from "@/lib/calendar-time";
import { AI_STATES } from "@/lib/agent/pipeline";
import type { WorkStageKey } from "@/lib/work-stage-model";
import { isYear, periodBounds } from "@/lib/ceo/ceo-ops-model";

// ---------- Bộ lọc trên URL ----------

/** Giá trị ô Khách = "Nội bộ" (việc không gắn khách). */
export const CEO_TASKS_INTERNAL = "internal";
/** Trần số việc đọc 1 lần (an toàn bộ nhớ) — vượt thì ghi cảnh báo ở máy chủ. */
export const CEO_TASKS_CAP = 5000;

export type YearMonth = string;

export interface CeoTasksQuery {
  /** Kỳ theo giờ VN: "YYYY-MM" (1 tháng) hoặc "YYYY" (cả năm — OGS-240). */
  month: string;
  /** "" = Tất cả · "internal" = Nội bộ · id khách. */
  customer: string;
}

export const isYearMonth = (value: unknown): value is YearMonth =>
  typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Tháng chứa ngày `ymd`. */
export const monthOf = (ymd: Ymd): YearMonth => ymd.slice(0, 7);

const ID_RE = /^[a-z0-9]{1,30}$/i;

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

// ---------- OGS-342: Tab 5 theo mockup — HÀM LỌC CHUNG của tab và trang Công việc ----------
//  Tab đếm số bằng matchesCeoMetric; link của mỗi số mở /calendar?view=tasks kèm tham số (ceoLinkHref); trang Công việc đọc lại tham số
//  (parseCeoLink) và lọc bằng CHÍNH matchesCeoLink trên cùng tập việc (ceo-tasks-server.ts loadCeoLinkIds) → số trên tab = số dòng mở ra.
//  Tập việc phần Người: việc đã vào làm, không Deal / Epic / Huỷ (truy vấn), người làm không phải Agent (việc chưa giao vẫn là Người).
//  Định nghĩa (spec OGS-342 mục 6; ngày theo giờ VN; "kỳ" = khoảng hạn from → to):
//   - due      Việc đến hạn      = hạn nằm trong kỳ.
//   - done     Hoàn thành        = hạn trong kỳ và đã Hoàn thành (DONE).
//   - ontime   Done đúng hạn     = Hoàn thành, mốc xong (completionMark: lúc nộp duyệt / lúc xong) ≤ hạn.
//   - late     Done trễ          = Hoàn thành, không đúng hạn (ontime + late = done).
//   - overdue  Quá hạn còn mở    = chưa đóng (không Hoàn thành / Huỷ) và hạn < bây giờ — MỌI hạn, không chỉ trong kỳ (khớp cờ Quá hạn của
//                                  trang Công việc: hạn chỉ có ngày → quá hạn từ 00:00 hôm sau).
//   - blocked  Blocked           = trạng thái Bị chặn (BLOCKED) lúc xem — mọi hạn, kể cả không có hạn.
//   - review   Chờ duyệt         = trạng thái Chờ duyệt (IN_REVIEW) lúc xem — mọi hạn, kể cả không có hạn.
//   - next7    Cần bàn giao 7 ngày = chưa đóng, chưa quá hạn, hạn từ hôm nay đến hết hôm nay + 6.
//  Gom: PIC = người làm chính (chưa giao → "none"); Khách = khách của việc (trực tiếp, không có thì khách gắn sớm nhất — như trang Công
//  việc; dự án không có ô khách); Dự án = dự án của epic chứa việc. Không gắn → "none".

export type CeoMetric = "due" | "done" | "ontime" | "late" | "overdue" | "blocked" | "review" | "next7";
export const CEO_METRICS: readonly CeoMetric[] = ["due", "done", "ontime", "late", "overdue", "blocked", "review", "next7"];
/** Số tính theo kỳ (cần khoảng hạn from → to). */
export const CEO_PERIOD_METRICS: ReadonlySet<CeoMetric> = new Set<CeoMetric>(["due", "done", "ontime", "late"]);

export type CeoDim = "pic" | "client" | "project";
export const CEO_DIMS: readonly CeoDim[] = ["pic", "client", "project"];
/** Khoá nhóm "Chưa giao" / "Chưa gắn khách" / "Chưa gắn dự án". */
export const CEO_NONE = "none";

/** Khoảng hạn của kỳ (ngày VN, gồm 2 đầu). from > to = kỳ rỗng (YTD năm chưa tới). */
export interface CeoDueRange {
  from: Ymd;
  to: Ymd;
}

/** 1 việc đã tính hạn thật + mốc xong + khách + dự án. */
export interface CeoDeliveryFact {
  id: string;
  status: string;
  assigneeId: string | null;
  /** Hạn thật (dueInstant). */
  due: Date | null;
  /** Mốc hoàn thành (completionMark). */
  mark: Date | null;
  customerId: string | null;
  projectId: string | null;
}

/** "Bây giờ" + "hôm nay" giờ VN. */
export interface CeoClock {
  now: Date;
  today: Ymd;
}

export const ceoClockOf = (now: Date): CeoClock => ({ now, today: vnYmdOfInstant(now) });

/** Chưa đóng (không Hoàn thành / Huỷ) — như trang Công việc (Chờ duyệt, Bị chặn vẫn là đang mở). */
export const isOpenStatus = (status: string): boolean => status !== "DONE" && status !== "CANCELLED";

/** Hạn có nằm trong kỳ (ngày VN) không. */
export function dueInRange(due: Date | null, range: CeoDueRange | null): boolean {
  if (!due || !range) return false;
  const day = vnYmdOfInstant(due);
  return day >= range.from && day <= range.to;
}

/** Việc có thuộc số `metric` không (kỳ chỉ dùng cho due / done / ontime / late). */
export function matchesCeoMetric(f: CeoDeliveryFact, metric: CeoMetric, range: CeoDueRange | null, clock: CeoClock): boolean {
  switch (metric) {
    case "due":
      return dueInRange(f.due, range);
    case "done":
      return dueInRange(f.due, range) && f.status === "DONE";
    case "ontime":
      return dueInRange(f.due, range) && isOnTime(f);
    case "late":
      return dueInRange(f.due, range) && f.status === "DONE" && !isOnTime(f);
    case "overdue":
      return isOpenStatus(f.status) && !!f.due && f.due.getTime() < clock.now.getTime();
    case "blocked":
      return f.status === "BLOCKED";
    case "review":
      return f.status === "IN_REVIEW";
    case "next7":
      return isOpenStatus(f.status) && !!f.due && f.due.getTime() >= clock.now.getTime() && vnYmdOfInstant(f.due) <= addDays(clock.today, 6);
  }
}

/** Khoá nhóm của việc theo PIC / Khách / Dự án ("none" = chưa có). */
export function ceoDimKey(f: CeoDeliveryFact, dim: CeoDim): string {
  const value = dim === "pic" ? f.assigneeId : dim === "client" ? f.customerId : f.projectId;
  return value ?? CEO_NONE;
}

/** Bộ lọc của 1 số trên tab — nằm trên link sang trang Công việc. */
export interface CeoLinkFilter {
  metric: CeoMetric;
  /** Khoảng hạn — chỉ số theo kỳ (CEO_PERIOD_METRICS); số khác = null. */
  range: CeoDueRange | null;
  pic: string | null;
  client: string | null;
  project: string | null;
}

/** Phần Người của tập việc: bỏ Huỷ và việc của Agent (việc chưa giao vẫn là Người). Giữ thứ tự. */
export function ceoPeopleFacts<T extends Pick<CeoDeliveryFact, "status" | "assigneeId">>(rows: readonly T[], agentIds: ReadonlySet<string>): T[] {
  return rows.filter((r) => !EXCLUDED_STATUSES.has(r.status) && !(r.assigneeId && agentIds.has(r.assigneeId)));
}

/** HÀM LỌC CHUNG: việc (phần Người) có thuộc bộ lọc link không — tab đếm và trang Công việc lọc cùng hàm này. */
export function matchesCeoLink(f: CeoDeliveryFact, filter: CeoLinkFilter, clock: CeoClock): boolean {
  for (const dim of CEO_DIMS) {
    const want = filter[dim];
    if (want !== null && ceoDimKey(f, dim) !== want) return false;
  }
  return matchesCeoMetric(f, filter.metric, CEO_PERIOD_METRICS.has(filter.metric) ? filter.range : null, clock);
}

// ----- Tham số link (trang Công việc /calendar?view=tasks) -----
//  ?from=&to= (khoảng hạn) · ?pic= · ?client= · ?project= (id hoặc "none") · số: không ghi = Việc đến hạn · done=all|ontime|late ·
//  overdue=1 · next7=1 · state=blocked|review. Link luôn kèm scope=company (phạm vi Toàn công ty).

/** Các tham số của bộ lọc CEO — Xoá lọc bỏ hết. */
export const CEO_LINK_KEYS = ["from", "to", "pic", "client", "project", "done", "overdue", "next7", "state"] as const;

const DONE_PARAM: Partial<Record<CeoMetric, string>> = { done: "all", ontime: "ontime", late: "late" };

/** Tham số của bộ lọc (chỉ các khoá CEO). */
export function ceoLinkParams(filter: CeoLinkFilter): URLSearchParams {
  const sp = new URLSearchParams();
  if (CEO_PERIOD_METRICS.has(filter.metric) && filter.range) {
    sp.set("from", filter.range.from);
    sp.set("to", filter.range.to);
  }
  for (const dim of CEO_DIMS) {
    const v = filter[dim];
    if (v !== null) sp.set(dim, v);
  }
  const done = DONE_PARAM[filter.metric];
  if (done) sp.set("done", done);
  if (filter.metric === "overdue") sp.set("overdue", "1");
  if (filter.metric === "next7") sp.set("next7", "1");
  if (filter.metric === "blocked" || filter.metric === "review") sp.set("state", filter.metric);
  return sp;
}

/** Link mở trang Công việc (phạm vi Toàn công ty) đúng danh sách tạo nên số. */
export function ceoLinkHref(filter: CeoLinkFilter): string {
  const sp = new URLSearchParams({ view: "tasks", scope: "company" });
  for (const [k, v] of ceoLinkParams(filter)) sp.set(k, v);
  return `/calendar?${sp.toString()}`;
}

type ParamGetter = (name: string) => string | readonly string[] | null | undefined;
const one = (v: string | readonly string[] | null | undefined): string | null =>
  (Array.isArray(v) ? (v[0] as string | undefined) : (v as string | null | undefined))?.trim() || null;

/** Link có mang tham số CEO nào không (có thì trang Công việc hiện chip Lọc từ CEO — kể cả khi tham số sai). */
export function hasCeoLinkParams(get: ParamGetter): boolean {
  return CEO_LINK_KEYS.some((k) => one(get(k)) !== null);
}

const dimValue = (raw: string | null): string | null | false => (raw === null ? null : raw === CEO_NONE || ID_RE.test(raw) ? raw : false);

/**
 * Đọc bộ lọc CEO từ link. Không có tham số CEO → null. Tham số sai (ngày / id lạ, 2 số cùng lúc, số theo kỳ thiếu from / to) → null
 * (trang Công việc hiện như thường, không đoán).
 */
export function parseCeoLink(get: ParamGetter): CeoLinkFilter | null {
  if (!hasCeoLinkParams(get)) return null;
  const done = one(get("done"));
  const state = one(get("state"));
  const marks: CeoMetric[] = [];
  if (done !== null) {
    const m = done === "all" ? "done" : done === "ontime" ? "ontime" : done === "late" ? "late" : null;
    if (!m) return null;
    marks.push(m);
  }
  if (one(get("overdue")) !== null) {
    if (one(get("overdue")) !== "1") return null;
    marks.push("overdue");
  }
  if (one(get("next7")) !== null) {
    if (one(get("next7")) !== "1") return null;
    marks.push("next7");
  }
  if (state !== null) {
    if (state !== "blocked" && state !== "review") return null;
    marks.push(state);
  }
  if (marks.length > 1) return null;
  const metric: CeoMetric = marks[0] ?? "due";
  const from = one(get("from"));
  const to = one(get("to"));
  let range: CeoDueRange | null = null;
  if (CEO_PERIOD_METRICS.has(metric)) {
    if (!isYmd(from) || !isYmd(to)) return null;
    range = { from, to };
  }
  const pic = dimValue(one(get("pic")));
  const client = dimValue(one(get("client")));
  const project = dimValue(one(get("project")));
  if (pic === false || client === false || project === false) return null;
  return { metric, range, pic, client, project };
}

/** Bộ lọc CEO đang áp trên trang Công việc (chip «Lọc từ CEO · Xoá lọc»). */
export interface CeoLinkView {
  filter: CeoLinkFilter;
  /** Tên PIC / Khách / Dự án đang lọc (null = nhóm "Chưa giao / Chưa gắn…" hoặc không còn tên). */
  names: Partial<Record<CeoDim, string | null>>;
  /** Số việc theo hàm lọc chung (= số trên tab). Màn hiện ít hơn khi có việc trang Công việc không cho người xem mở. */
  total: number;
  capped: boolean;
}

/** Bỏ mọi tham số CEO khỏi link (nút Xoá lọc) — giữ phần còn lại (view, scope…). */
export function withoutCeoLink(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of CEO_LINK_KEYS) next.delete(k);
  return next;
}

// ----- Số của tab -----

export type CeoDeliveryCounts = Record<CeoMetric, number>;

const zeroCounts = (): CeoDeliveryCounts => ({ due: 0, done: 0, ontime: 0, late: 0, overdue: 0, blocked: 0, review: 0, next7: 0 });

/** % 1 chữ số thập phân; mẫu 0 → null (hiện «—»). */
export function pct1Of(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export interface CeoDeliveryKpis extends CeoDeliveryCounts {
  /** Hoàn thành / Việc đến hạn. */
  donePct: number | null;
  /** Done đúng hạn / Hoàn thành. */
  onTimePct: number | null;
}

export interface CeoDeliveryRow extends CeoDeliveryCounts {
  /** id người / khách / dự án, hoặc "none". */
  key: string;
  /** Tên (null = nhóm "none" hoặc không còn tên — giao diện điền chữ). */
  name: string | null;
  onTimePct: number | null;
}

export interface CeoDeliverySummary {
  kpis: CeoDeliveryKpis;
  rows: Record<CeoDim, CeoDeliveryRow[]>;
}

/** Cột của bảng / biểu đồ — hàng có ít nhất 1 số > 0 ở đây mới hiện. */
const ROW_METRICS: readonly CeoMetric[] = ["due", "ontime", "late", "overdue", "next7"];

/**
 * Số của tab từ phần Người (ceoPeopleFacts): KPI + hàng theo PIC / Khách / Dự án. Mỗi số đếm bằng matchesCeoMetric (cùng hàm với link).
 * Hàng xếp Đến hạn giảm dần, rồi tên. Mỗi việc thuộc đúng 1 hàng mỗi kiểu gom → tổng mỗi cột không đổi khi đổi PIC / Khách / Dự án.
 */
export function summarizeDelivery(
  facts: readonly CeoDeliveryFact[],
  range: CeoDueRange,
  clock: CeoClock,
  names: Readonly<Record<CeoDim, ReadonlyMap<string, string>>>,
): CeoDeliverySummary {
  const kpi = zeroCounts();
  const maps: Record<CeoDim, Map<string, CeoDeliveryCounts>> = { pic: new Map(), client: new Map(), project: new Map() };
  for (const f of facts) {
    const hits = CEO_METRICS.filter((m) => matchesCeoMetric(f, m, CEO_PERIOD_METRICS.has(m) ? range : null, clock));
    if (hits.length === 0) continue;
    for (const m of hits) kpi[m] += 1;
    for (const dim of CEO_DIMS) {
      const key = ceoDimKey(f, dim);
      const c = maps[dim].get(key) ?? zeroCounts();
      for (const m of hits) c[m] += 1;
      maps[dim].set(key, c);
    }
  }
  const rowsOf = (dim: CeoDim): CeoDeliveryRow[] =>
    [...maps[dim]]
      .filter(([, c]) => ROW_METRICS.some((m) => c[m] > 0))
      .map(([key, c]) => ({ key, name: key === CEO_NONE ? null : (names[dim].get(key) ?? null), ...c, onTimePct: pct1Of(c.ontime, c.done) }))
      .sort((a, b) => b.due - a.due || (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff", "vi") || a.key.localeCompare(b.key));
  return {
    kpis: { ...kpi, donePct: pct1Of(kpi.done, kpi.due), onTimePct: pct1Of(kpi.ontime, kpi.done) },
    rows: { pic: rowsOf("pic"), client: rowsOf("client"), project: rowsOf("project") },
  };
}

/** Màu 3 đoạn cột Delivery + chú thích — đúng mockup (Done đúng hạn / Done trễ / Quá hạn mở). */
export const CEO_DELIVERY_COLORS = { ontime: "#3b795e", late: "#cbb375", overdue: "#ba6755" } as const;

/** Số mục tối đa trên biểu đồ Delivery. */
export const CEO_CHART_MAX = 10;

/** Biểu đồ Delivery: mục có tổng 3 cột (đúng hạn + trễ + quá hạn mở) lớn nhất, tối đa `max`; `more` = số mục còn lại (có tổng > 0). */
export function deliveryChartRows(rows: readonly CeoDeliveryRow[], max = CEO_CHART_MAX): { rows: CeoDeliveryRow[]; more: number } {
  const total = (r: CeoDeliveryRow) => r.ontime + r.late + r.overdue;
  const ranked = rows.filter((r) => total(r) > 0).sort((a, b) => total(b) - total(a));
  return { rows: ranked.slice(0, max), more: Math.max(0, ranked.length - max) };
}

/** Độ dài thanh Điểm nghẽn (%), theo số lớn nhất trong 3 số; tất cả 0 → 0. */
export function bottleneckWidths(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((v) => (max > 0 ? Math.round((v / max) * 1000) / 10 : 0));
}

/** Link cũ của tab (?month=YYYY-MM / ?year=YYYY, ô Tháng riêng OGS-191 / OGS-240 đã bỏ) → giá trị ?ky= cùng kỳ; không có → null. */
export function legacyTasksKy(params: Readonly<Record<string, string | string[] | undefined>>): string | null {
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const month = pick(params.month);
  if (isYearMonth(month)) return month;
  const year = pick(params.year);
  return year !== undefined && isYear(year) ? year : null;
}

/** Dữ liệu tab gửi xuống giao diện. */
export interface CeoTasksData {
  range: CeoDueRange;
  summary: CeoDeliverySummary;
  agentCards: AgentCards;
  /** Vượt trần số việc đọc 1 lần (số có thể thiếu). */
  capped: boolean;
}
