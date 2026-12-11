import type { GoalStatus } from "@prisma/client";
import type { TimelineGoal } from "@/lib/goal-types";
import {
  analyzeGoalPlan,
  type GoalPlanAnalysis,
  type GoalPlanHealth,
  type PlanEpicInput,
  type PlanItemInput,
} from "@/lib/goal-plan";
import type { TimelineScale } from "@/lib/timeline-scale";
import { isTimelineYear } from "@/lib/timeline-month";
import { isClosedStatus } from "@/lib/work-item-status";

// Goal là BỘ LỌC của Timeline space: chọn 1 goal (URL ?goal=) → chỉ còn epic của goal + việc trong epic,
// thang thời gian vừa khít goal, vạch ngày mục tiêu, thanh vượt mốc tô đỏ. THUẦN (không React) → dễ kiểm.

type DateLike = Date | string | null | undefined;

const MS_DAY = 86_400_000;
/** Cột @db.Date = 00:00 UTC của ngày lịch VN; ngày kéo-thả = 00:00 giờ máy (VN). +7h rồi lấy ngày UTC → cả 2 về đúng ngày VN. */
const VN_OFFSET_MS = 7 * 3_600_000;

/** Giá trị "Chưa gắn goal" của bộ lọc (URL: `none`). */
export const NO_GOAL_KEY = "__no_goal";
export const GOAL_PARAM = "goal";
/** Link cũ chọn nhiều goal (?goals=a,b) → lấy goal đầu tiên, viết lại thành ?goal=. */
export const LEGACY_GOALS_PARAM = "goals";
const NO_GOAL_TOKEN = "none";
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Lề thang thời gian khi xem theo goal: trước ngày sớm nhất / sau ngày muộn nhất. */
const FOCUS_PAD_BEFORE_DAYS = 7;
const FOCUS_PAD_AFTER_DAYS = 14;
/** Bề rộng tối thiểu 1 tuần (px) khi xem theo goal — goal dài vẫn vừa màn; nhãn tuần tự gọn lại theo bề rộng. */
const FOCUS_WEEK_MIN_PX = 20;

// ── Goal đang lọc trên URL ──

/** "id1" / "none" → id / NO_GOAL_KEY; danh sách cũ "id1,id2" → giá trị hợp lệ ĐẦU TIÊN. null khi không có gì hợp lệ. */
export function parseGoalParam(raw: string | null | undefined): string | null {
  if (!raw) return null;
  for (const part of raw.split(",")) {
    const token = part.trim();
    if (token === NO_GOAL_TOKEN) return NO_GOAL_KEY;
    if (ID_RE.test(token)) return token;
  }
  return null;
}

/** Goal trên URL: ?goal= trước, không có thì link cũ ?goals=. */
export function readGoalParam(params: Pick<URLSearchParams, "get">): string | null {
  return parseGoalParam(params.get(GOAL_PARAM) ?? params.get(LEGACY_GOALS_PARAM));
}

/** Chuỗi query mới (giữ tham số khác, bỏ ?goals= cũ). "" khi không còn gì. */
export function goalSelectionSearch(currentSearch: string, id: string | null): string {
  const params = new URLSearchParams(currentSearch);
  params.delete(GOAL_PARAM);
  params.delete(LEGACY_GOALS_PARAM);
  if (id) params.set(GOAL_PARAM, id === NO_GOAL_KEY ? NO_GOAL_TOKEN : id);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Không lọc → khớp tất cả; đang lọc → goal của epic (hoặc "chưa gắn") phải đúng goal đang chọn. */
export function matchesGoalSelection(goalId: string | null | undefined, selected: string | null): boolean {
  return selected === null || (goalId ?? NO_GOAL_KEY) === selected;
}

// ── Ngày ──

function toDate(v: DateLike): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Số thứ tự ngày lịch VN (so sánh theo NGÀY, không lệch múi giờ). */
export function vnDayIndex(v: DateLike): number | null {
  const d = toDate(v);
  return d ? Math.floor((d.getTime() + VN_OFFSET_MS) / MS_DAY) : null;
}

/** 00:00 giờ máy của NGÀY LỊCH VN của 1 mốc (khớp lưới tháng/tuần vẽ theo giờ máy). */
export function localDayOf(v: DateLike): Date | null {
  const idx = vnDayIndex(v);
  if (idx === null) return null;
  const u = new Date(idx * MS_DAY);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/** Thứ Hai đầu tuần, 00:00 giờ máy. */
function startOfWeek(d: Date): Date {
  return addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7));
}

/** "30/11" theo ngày lịch VN. */
export function shortDay(v: DateLike): string {
  const idx = vnDayIndex(v);
  if (idx === null) return "";
  const u = new Date(idx * MS_DAY);
  return `${u.getUTCDate()}/${u.getUTCMonth() + 1}`;
}

/** Ngày mục tiêu gọn "30/11" (giao diện ghép chữ "Mục tiêu" / "Target" qua i18n) — null khi goal chưa có ngày mục tiêu. */
export function goalTargetDay(goal: Pick<TimelineGoal, "endDate">): string | null {
  return goal.endDate ? shortDay(goal.endDate) : null;
}

// ── Thanh goal (dòng GOAL khi xem theo goal) ──

/** Khoảng vẽ thanh goal: ranh giới ngày giống thanh epic (00:00 giờ máy), mốc cuối = HẾT ngày mục tiêu. */
export interface GoalBarSpan {
  start: Date;
  /** 00:00 ngày SAU ngày mục tiêu — hoặc cuối thang khi goal chưa có ngày mục tiêu. */
  end: Date;
  /** Goal chưa có ngày bắt đầu → thanh bắt đầu từ ngày kế hoạch sớm nhất (hoặc hôm nay), mép trái nét đứt. */
  openStart: boolean;
  /** Goal chưa có ngày mục tiêu → thanh chạy tới cuối thang, mép phải nét đứt. */
  openEnd: boolean;
}

/** null khi goal chưa có ngày nào. `plannedStart` = ngày sớm nhất của kế hoạch (epic + việc). */
export function goalBarSpan(
  goal: Pick<TimelineGoal, "startDate" | "endDate">,
  plannedStart: DateLike,
  today: Date,
  scale: Pick<TimelineScale, "timelineEnd">,
): GoalBarSpan | null {
  const start = localDayOf(goal.startDate);
  const target = localDayOf(goal.endDate);
  if (target) {
    const end = addDays(target, 1);
    if (start) return { start: start < end ? start : target, end, openStart: false, openEnd: false };
    const from = localDayOf(plannedStart) ?? localDayOf(today) ?? target;
    return { start: from < end ? from : target, end, openStart: true, openEnd: false };
  }
  if (!start) return null;
  return { start, end: scale.timelineEnd > start ? scale.timelineEnd : addDays(start, 1), openStart: false, openEnd: true };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "01/09/2026" theo ngày lịch VN. */
function vnDateText(v: DateLike): string | null {
  const idx = vnDayIndex(v);
  if (idx === null) return null;
  const u = new Date(idx * MS_DAY);
  return `${pad2(u.getUTCDate())}/${pad2(u.getUTCMonth() + 1)}/${u.getUTCFullYear()}`;
}

export interface GoalRangeText {
  /** range: có cả 2 ngày · until: chỉ có ngày mục tiêu · from: chỉ có ngày bắt đầu. Chữ "Đến" / "Từ" ghép ở giao diện (i18n). */
  kind: "range" | "until" | "from";
  /** range: "01/09 → 30/11/2026" (khác năm: đủ năm 2 đầu) · until / from: ngày "30/11/2026". */
  full: string;
  /** Bản gọn khi thanh hẹp: "01/09 → 30/11" · "30/11". */
  short: string;
}

export function goalRangeText(goal: Pick<TimelineGoal, "startDate" | "endDate">): GoalRangeText | null {
  const s = vnDateText(goal.startDate);
  const e = vnDateText(goal.endDate);
  if (s && e) {
    const full = s.slice(6) === e.slice(6) ? `${s.slice(0, 5)} → ${e}` : `${s} → ${e}`;
    return { kind: "range", full, short: `${s.slice(0, 5)} → ${e.slice(0, 5)}` };
  }
  if (e) return { kind: "until", full: e, short: e.slice(0, 5) };
  if (s) return { kind: "from", full: s, short: s.slice(0, 5) };
  return null;
}

/** Số ngày của goal, tính cả 2 đầu (01/09 → 30/11 = 91). null khi thiếu 1 trong 2 ngày. */
export function goalDurationDays(goal: Pick<TimelineGoal, "startDate" | "endDate">): number | null {
  const s = vnDayIndex(goal.startDate);
  const e = vnDayIndex(goal.endDate);
  return s !== null && e !== null && e >= s ? e - s + 1 : null;
}

/** left: còn `days` ngày · today: hôm nay là ngày mục tiêu · late: đã quá `days` ngày. Chữ ghép ở giao diện (i18n).
 *  null khi goal đã đóng hoặc chưa có ngày mục tiêu. */
export interface GoalCountdown {
  kind: "left" | "today" | "late";
  days: number;
  late: boolean;
}

export function goalCountdown(goal: Pick<TimelineGoal, "status" | "endDate">, today: Date): GoalCountdown | null {
  if (CLOSED.includes(goal.status)) return null;
  const t = vnDayIndex(goal.endDate);
  const d = vnDayIndex(today);
  if (t === null || d === null) return null;
  const left = t - d;
  if (left > 0) return { kind: "left", days: left, late: false };
  if (left === 0) return { kind: "today", days: 0, late: false };
  return { kind: "late", days: -left, late: true };
}

/** Thanh kết thúc sau ngày mục tiêu bao nhiêu ngày (0 = không vượt / thiếu ngày). */
export function overrunDays(end: DateLike, target: DateLike): number {
  const e = vnDayIndex(end);
  const t = vnDayIndex(target);
  return e !== null && t !== null && e > t ? e - t : 0;
}

// ── Lịch của 1 việc ──

export interface SprintDates {
  startDate: DateLike;
  endDate: DateLike;
}

/** sprint: thanh từ đầu sprint → hạn (không có hạn thì hết sprint) · deadline: mốc 1 ngày · none: chưa lên lịch. */
export interface ItemSchedule {
  kind: "sprint" | "deadline" | "none";
  start: Date | null;
  end: Date | null;
}

export function itemSchedule(
  item: { deadline: DateLike; sprintId: string | null },
  sprintById: ReadonlyMap<string, SprintDates>,
): ItemSchedule {
  const sprint = item.sprintId ? sprintById.get(item.sprintId) : undefined;
  const deadline = toDate(item.deadline);
  const sStart = toDate(sprint?.startDate);
  const end = deadline ?? toDate(sprint?.endDate);
  if (sStart && end) return { kind: "sprint", start: sStart <= end ? sStart : end, end };
  if (deadline) return { kind: "deadline", start: deadline, end: deadline };
  return { kind: "none", start: null, end: null };
}

/** Việc chưa đóng (chưa Xong / Hủy), không hạn, không sprint → chip "Chưa lên lịch" (cùng định nghĩa với analyzeGoalPlan). */
export function isUnscheduled(item: { status: string; deadline: DateLike; sprintId: string | null }): boolean {
  return !isClosedStatus(item.status) && !item.deadline && !item.sprintId;
}

// ── Xếp hạng goal "đáng xem nhất lúc này" ──

const CLOSED: readonly GoalStatus[] = ["DONE", "CANCELLED"];

/** 0 đang chạy · 1 sắp bắt đầu · 2 quá ngày mục tiêu mà chưa đóng · 3 đã xong / huỷ. */
export function goalRelevanceGroup(goal: Pick<TimelineGoal, "status" | "startDate" | "endDate">, today: Date): 0 | 1 | 2 | 3 {
  if (CLOSED.includes(goal.status)) return 3;
  const t = vnDayIndex(today) ?? 0;
  const end = vnDayIndex(goal.endDate);
  const start = vnDayIndex(goal.startDate);
  if (end !== null && end < t) return 2;
  if (start !== null && start > t) return 1;
  return 0;
}

/** Khoá i18n của nhóm goal theo goalRelevanceGroup (0..3) — chữ ở components.spaces.timelineGoalPicker.nhom.*. */
export const GOAL_RELEVANCE_KEYS = ["dangChay", "sapBatDau", "quaNgayMucTieu", "daXong"] as const;

/** Đang chạy (sắp tới hạn trước) → sắp bắt đầu → quá hạn (mới quá trước) → đã đóng. */
export function rankGoalsByRelevance<G extends Pick<TimelineGoal, "title" | "status" | "startDate" | "endDate">>(
  goals: readonly G[],
  today: Date,
): G[] {
  const endKey = (g: G, group: number) => {
    const end = vnDayIndex(g.endDate);
    if (end === null) return Number.MAX_SAFE_INTEGER;
    return group === 2 || group === 3 ? -end : end;
  };
  return goals
    .map((g) => ({ g, group: goalRelevanceGroup(g, today) }))
    .sort((a, b) => a.group - b.group || endKey(a.g, a.group) - endKey(b.g, b.group) || a.g.title.localeCompare(b.g.title, "vi"))
    .map((x) => x.g);
}

// ── Thang thời gian vừa khít goal ──

/** Từ (ngày sớm nhất − 1 tuần) tới (ngày muộn nhất + 2 tuần), canh theo tuần; tháng đầu có thể là nửa tháng. */
export function buildFocusScale(dates: readonly Date[], today: Date): TimelineScale {
  const times = (dates.length > 0 ? dates : [today]).map((d) => d.getTime());
  const min = new Date(Math.min(...times));
  const max = new Date(Math.max(...times));
  const timelineStart = startOfWeek(addDays(min, -FOCUS_PAD_BEFORE_DAYS));
  const timelineEnd = addDays(startOfWeek(addDays(max, FOCUS_PAD_AFTER_DAYS)), 7);
  const months: Date[] = [timelineStart];
  let m = new Date(timelineStart.getFullYear(), timelineStart.getMonth() + 1, 1);
  while (m < timelineEnd) {
    months.push(m);
    m = new Date(m.getFullYear(), m.getMonth() + 1, 1);
  }
  const totalDays = Math.round((timelineEnd.getTime() - timelineStart.getTime()) / MS_DAY);
  return { timelineStart, timelineEnd, months, totalDays };
}

/** Bề rộng tối thiểu của timeline khi xem theo goal (px). */
export function focusMinWidth(scale: TimelineScale, leftW: number): number {
  return Math.max(720, Math.ceil(scale.totalDays / 7) * FOCUS_WEEK_MIN_PX + leftW);
}

/** Thanh/mốc có nằm (một phần) trong thang hiện tại không — sprint/release ngoài khoảng thì ẩn. */
export function overlapsScale(start: DateLike, end: DateLike, scale: TimelineScale): boolean {
  const s = toDate(start) ?? toDate(end);
  const e = toDate(end) ?? s;
  return !!s && !!e && e >= scale.timelineStart && s < scale.timelineEnd;
}

// ── Mô hình chế độ xem theo goal ──

export interface FocusEpic {
  id: string;
  title: string;
  status: string;
  startDate: Date | string | null;
  endDate: Date | string | null;
  goal?: { id: string } | null;
  assignee: { id: string; name: string } | null;
}

export interface FocusItem {
  id: string;
  title: string;
  status: string;
  parentId: string | null;
  deadline: DateLike;
  sprintId: string | null;
  assignee: { id: string; name: string } | null;
  estimate: number | null;
}

export interface GoalFocusModel<E> {
  /** goalId hoặc NO_GOAL_KEY. */
  key: string;
  /** Goal đang chọn — null khi chọn "Chưa gắn goal". */
  goal: TimelineGoal | null;
  /** Đang xem "Chưa gắn goal" → hiện cả việc không có epic. */
  noGoal: boolean;
  /** Epic hiện (đã qua bộ lọc tìm kiếm / sản phẩm / epic). */
  epics: E[];
  /** Tổng epic của goal trong space (chưa lọc) — 0 → trạng thái trống "Gắn epic / Tạo epic". */
  totalEpics: number;
  scale: TimelineScale;
  /** Phân tích kế hoạch của goal — null khi "Chưa gắn goal". */
  analysis: GoalPlanAnalysis | null;
  /** Ngày mục tiêu của goal (để tô thanh vượt mốc) — null khi "Chưa gắn goal" / goal chưa có ngày. */
  target: DateLike;
}

export interface GoalFocusInput<E extends FocusEpic, I extends FocusItem> {
  /** goalId / NO_GOAL_KEY đang chọn. */
  selected: string;
  goalsById: ReadonlyMap<string, TimelineGoal>;
  /** Mọi epic của space (chưa lọc). */
  epics: readonly E[];
  /** Epic sau bộ lọc (tìm kiếm, sản phẩm, epic). */
  visibleEpics: readonly E[];
  /** Mọi việc của space (chưa lọc). */
  items: readonly I[];
  /** Việc sau bộ lọc — để thang thời gian ôm đúng những gì đang hiện. */
  visibleItems: readonly I[];
  sprintById: ReadonlyMap<string, SprintDates>;
  /** UTC-midnight ngày lịch VN (vnDateOnly()). */
  today: Date;
}

function planEpic(e: FocusEpic): PlanEpicInput {
  return {
    id: e.id,
    title: e.title,
    status: e.status,
    startDate: toDate(e.startDate),
    endDate: toDate(e.endDate),
    goalId: e.goal?.id ?? null,
    assignee: e.assignee,
  };
}

function planItem(it: FocusItem, sprintById: ReadonlyMap<string, SprintDates>): PlanItemInput {
  const sprint = it.sprintId ? sprintById.get(it.sprintId) : undefined;
  return {
    id: it.id,
    title: it.title,
    status: it.status,
    parentId: it.parentId,
    deadline: toDate(it.deadline),
    sprint: sprint ? { startDate: toDate(sprint.startDate), endDate: toDate(sprint.endDate) } : null,
    assignee: it.assignee,
    estimate: it.estimate,
  };
}

/** Ngày dùng để co giãn thang: ngày goal (hết ngày mục tiêu), epic đang hiện, lịch việc đang hiện. */
function focusDates<E extends FocusEpic, I extends FocusItem>(
  goals: readonly TimelineGoal[],
  epics: readonly E[],
  items: readonly I[],
  sprintById: ReadonlyMap<string, SprintDates>,
): Date[] {
  const out: Date[] = [];
  for (const g of goals) {
    const s = localDayOf(g.startDate);
    const t = localDayOf(g.endDate);
    if (s) out.push(s);
    if (t) out.push(addDays(t, 1));
  }
  for (const e of epics) {
    const s = toDate(e.startDate);
    const end = toDate(e.endDate);
    if (s) out.push(s);
    if (end) out.push(end);
  }
  for (const it of items) {
    const sch = itemSchedule(it, sprintById);
    if (sch.start) out.push(sch.start);
    if (sch.end) out.push(sch.end);
  }
  // Ngày gõ nhầm năm (0202, 2206…) không được kéo giãn thang thời gian ra hàng trăm năm (như Timeline thường).
  return out.filter(isTimelineYear);
}

export function buildGoalFocusModel<E extends FocusEpic, I extends FocusItem>(input: GoalFocusInput<E, I>): GoalFocusModel<E> {
  const { selected: key, goalsById, epics, visibleEpics, items, visibleItems, sprintById, today } = input;
  const noGoal = key === NO_GOAL_KEY;
  const goal = noGoal ? null : (goalsById.get(key) ?? null);
  const inGoal = (e: FocusEpic) => (e.goal?.id ?? NO_GOAL_KEY) === key;

  const shownEpics = visibleEpics.filter(inGoal);
  const shownEpicIds = new Set(shownEpics.map((e) => e.id));
  const shownItems = visibleItems.filter((it) => (it.parentId ? shownEpicIds.has(it.parentId) : noGoal));
  const scale = buildFocusScale(focusDates(goal ? [goal] : [], shownEpics, shownItems, sprintById), localDayOf(today) ?? today);

  let analysis: GoalPlanAnalysis | null = null;
  if (goal) {
    const planEpics = epics.filter(inGoal).map(planEpic);
    const planEpicIds = new Set(planEpics.map((e) => e.id));
    const planItems = items.filter((it) => it.parentId && planEpicIds.has(it.parentId)).map((it) => planItem(it, sprintById));
    analysis = analyzeGoalPlan(goal, planEpics, planItems, today);
  }

  return {
    key,
    goal,
    noGoal,
    epics: shownEpics,
    totalEpics: epics.filter(inGoal).length,
    scale,
    analysis,
    target: goal?.endDate ?? null,
  };
}

/** Sức khoẻ kế hoạch của từng goal (cho bộ chọn goal) — 1 lần dựng input, rồi analyzeGoalPlan từng goal. */
export function goalHealthMap<E extends FocusEpic, I extends FocusItem>(
  goals: readonly TimelineGoal[],
  epics: readonly E[],
  items: readonly I[],
  sprintById: ReadonlyMap<string, SprintDates>,
  today: Date,
): Map<string, GoalPlanHealth> {
  const planEpics = epics.filter((e) => e.goal).map(planEpic);
  const epicIds = new Set(planEpics.map((e) => e.id));
  const planItems = items.filter((it) => it.parentId && epicIds.has(it.parentId)).map((it) => planItem(it, sprintById));
  return new Map(goals.map((g) => [g.id, analyzeGoalPlan(g, planEpics, planItems, today).health]));
}
