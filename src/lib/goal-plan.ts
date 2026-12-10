import type { GoalStatus } from "@prisma/client";
import { isClosedStatus } from "@/lib/work-item-status";

// Phân tích KẾ HOẠCH của 1 goal trên Timeline space (chế độ "xem theo goal"): goal → các epic → công việc.
// THUẦN (không DB) — HỢP ĐỒNG giữa timeline (space-timeline.tsx) và khối tóm tắt (timeline-goal-plan-summary.tsx).
// Chữ ký cố định; chỉ được THÊM trường tuỳ chọn.

type DateLike = Date | string | null;

export interface PlanGoalInput {
  id: string;
  title: string;
  status: GoalStatus;
  score: number | null;
  startDate: DateLike;
  /** Ngày mục tiêu. */
  endDate: DateLike;
  owner: { id: string; name: string } | null;
}

export interface PlanEpicInput {
  id: string;
  title: string;
  status: string;
  startDate: DateLike;
  endDate: DateLike;
  goalId: string | null;
  assignee: { id: string; name: string } | null;
}

export interface PlanItemInput {
  id: string;
  title: string;
  status: string;
  /** Epic cha. */
  parentId: string | null;
  deadline: DateLike;
  /** Sprint chứa việc (khoảng ngày của sprint = lịch dự kiến của việc). */
  sprint: { startDate: DateLike; endDate: DateLike } | null;
  assignee: { id: string; name: string } | null;
  /** Giờ ước lượng. */
  estimate: number | null;
}

export type GoalPlanHealth = "ON_PLAN" | "AT_RISK" | "OFF_PLAN" | "NO_PLAN";

/** Mức độ của 1 lý do: danger = làm lệch kế hoạch, warning = rủi ro, info = ghi chú (không đổi health). */
export type GoalPlanReasonTone = "danger" | "warning" | "info";

/** Mã lý do (ổn định, để UI lọc/không lặp lại thông tin đã hiện ở chỗ khác). */
export type GoalPlanReasonCode =
  | "NO_EPICS"
  | "NO_DATES"
  | "OVERRUN"
  | "TARGET_PASSED"
  | "OVERDUE"
  | "TIME_PRESSURE"
  | "EPICS_UNDATED"
  | "ITEMS_UNSCHEDULED"
  | "ITEMS_UNASSIGNED"
  | "NO_TARGET";

export interface GoalPlanReason {
  code: GoalPlanReasonCode;
  text: string;
  tone: GoalPlanReasonTone;
}

export interface GoalPlanAnalysis {
  goalId: string;
  epics: number;
  epicsDone: number;
  items: number;
  itemsDone: number;
  itemsInProgress: number;
  /** % việc xong (null khi chưa có việc). */
  progressPct: number | null;
  /** Ngày sớm nhất / muộn nhất của kế hoạch (epic + việc). */
  plannedStart: Date | null;
  plannedEnd: Date | null;
  /** Kế hoạch kết thúc sau ngày mục tiêu bao nhiêu ngày (null = không có ngày mục tiêu / không vượt). */
  overrunDays: number | null;
  /** Epic CHƯA XONG không có cả ngày bắt đầu lẫn ngày kết thúc. */
  epicsWithoutDates: { id: string; title: string }[];
  /** Epic có ngày kết thúc sau ngày mục tiêu (muộn nhất trước). */
  epicsAfterTarget: { id: string; title: string; endDate: Date }[];
  itemsAfterTarget: number;
  /** Việc CHƯA XONG chưa có hạn và chưa vào sprint có ngày (việc đã xong không cần lịch nữa). */
  itemsUnscheduled: number;
  itemsUnassigned: number;
  /** Việc quá hạn (hạn < hôm nay, chưa xong). */
  itemsOverdue: number;
  estimateHours: { total: number; done: number };
  health: GoalPlanHealth;
  /** Lý do ngắn, tiếng Việt, để hiện cho người dùng ("2 epic chưa có ngày", "Kế hoạch trễ 12 ngày so với mục tiêu"…). */
  reasons: string[];
  /** Cùng thứ tự với `reasons`, kèm mã + mức độ để tô màu. */
  reasonDetails?: GoalPlanReason[];
  /** Số ngày tới ngày mục tiêu (âm = đã quá; null = goal chưa có ngày mục tiêu). */
  daysToTarget?: number | null;
}

// ── Quy tắc health (đơn giản, có chủ đích) ──
// NO_PLAN : không có epic nào, HOẶC không epic nào có ngày và không việc nào lên lịch.
// OFF_PLAN: kế hoạch kết thúc sau ngày mục tiêu (overrunDays > 0), HOẶC đã quá ngày mục tiêu mà còn việc chưa xong.
// AT_RISK : có epic chưa xong không có ngày, việc chưa lên lịch, việc quá hạn, HOẶC sắp hết giờ:
//           còn < 15% thời gian của goal mà mới xong < 70% việc.
// ON_PLAN : còn lại.
/** Còn ít hơn tỉ lệ này của thời gian goal → coi là "sắp hết giờ". */
export const PLAN_TIME_LEFT_RISK_RATIO = 0.15;
/** …và tiến độ dưới mức này (%) → rủi ro. */
export const PLAN_PROGRESS_RISK_PCT = 70;

const MS_DAY = 86_400_000;
const DONE = "DONE";
const IN_PROGRESS = "IN_PROGRESS";

/** Về UTC-midnight của ngày (cột @db.Date lưu 00:00 UTC của ngày lịch VN) — so sánh theo NGÀY. */
function toDay(v: DateLike | undefined): Date | null {
  if (v == null || v === "") return null;
  const d = v instanceof Date ? v : new Date(v);
  const t = d.getTime();
  if (Number.isNaN(t)) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / MS_DAY);
}

function minDay(days: readonly Date[]): Date | null {
  return days.length ? new Date(Math.min(...days.map((d) => d.getTime()))) : null;
}

function maxDay(days: readonly Date[]): Date | null {
  return days.length ? new Date(Math.max(...days.map((d) => d.getTime()))) : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

interface PlanWindow {
  start: Date;
  end: Date;
}

/** Lịch dự kiến của việc: khoảng ngày sprint (nếu sprint có ngày) → hạn (1 ngày) → chưa lên lịch. */
function itemWindow(item: PlanItemInput): PlanWindow | null {
  const s = toDay(item.sprint?.startDate);
  const e = toDay(item.sprint?.endDate);
  if (s || e) {
    const start = (s ?? e)!;
    const end = (e ?? s)!;
    return start <= end ? { start, end } : { start: end, end: start };
  }
  const deadline = toDay(item.deadline);
  return deadline ? { start: deadline, end: deadline } : null;
}

interface EpicFacts {
  count: number;
  done: number;
  withAnyDate: number;
  withoutDates: { id: string; title: string }[];
  afterTarget: { id: string; title: string; endDate: Date }[];
  days: Date[];
}

function epicFacts(epics: readonly PlanEpicInput[], target: Date | null): EpicFacts {
  const facts: EpicFacts = { count: epics.length, done: 0, withAnyDate: 0, withoutDates: [], afterTarget: [], days: [] };
  for (const epic of epics) {
    const isDone = epic.status === DONE;
    const start = toDay(epic.startDate);
    const end = toDay(epic.endDate);
    if (isDone) facts.done++;
    if (start) facts.days.push(start);
    if (end) facts.days.push(end);
    if (start || end) facts.withAnyDate++;
    else if (!isClosedStatus(epic.status)) facts.withoutDates.push({ id: epic.id, title: epic.title });
    if (target && end && end > target) facts.afterTarget.push({ id: epic.id, title: epic.title, endDate: end });
  }
  facts.afterTarget.sort((a, b) => b.endDate.getTime() - a.endDate.getTime());
  return facts;
}

interface ItemFacts {
  count: number;
  done: number;
  inProgress: number;
  scheduled: number;
  unscheduled: number;
  unassigned: number;
  overdue: number;
  afterTarget: number;
  estimateTotal: number;
  estimateDone: number;
  days: Date[];
}

function itemFacts(items: readonly PlanItemInput[], target: Date | null, today: Date): ItemFacts {
  const facts: ItemFacts = {
    count: items.length, done: 0, inProgress: 0, scheduled: 0, unscheduled: 0, unassigned: 0,
    overdue: 0, afterTarget: 0, estimateTotal: 0, estimateDone: 0, days: [],
  };
  for (const item of items) {
    const isDone = item.status === DONE;
    const isClosed = isClosedStatus(item.status);
    const win = itemWindow(item);
    const deadline = toDay(item.deadline);
    const estimate = Number.isFinite(item.estimate) ? Math.max(0, item.estimate ?? 0) : 0;
    if (isDone) facts.done++;
    if (item.status === IN_PROGRESS) facts.inProgress++;
    if (win) {
      facts.scheduled++;
      facts.days.push(win.start, win.end);
      if (target && win.end > target) facts.afterTarget++;
    } else if (!isClosed) facts.unscheduled++;
    // Đếm "còn mở" bỏ cả việc Hủy (OGS-84); đếm "đã Xong" giữ nguyên.
    if (!isClosed && !item.assignee) facts.unassigned++;
    if (!isClosed && deadline && deadline < today) facts.overdue++;
    facts.estimateTotal += estimate;
    if (isDone) facts.estimateDone += estimate;
  }
  return facts;
}

interface HealthInput {
  goal: PlanGoalInput;
  today: Date;
  target: Date | null;
  plannedStart: Date | null;
  overrunDays: number | null;
  progressPct: number | null;
  epics: EpicFacts;
  items: ItemFacts;
}

/** Việc còn lại: việc chưa xong; chưa chia việc thì tính epic chưa xong. */
function remainingWork(h: HealthInput): { count: number; unit: "việc" | "epic" } {
  if (h.items.count > 0) return { count: h.items.count - h.items.done, unit: "việc" };
  return { count: h.epics.count - h.epics.done, unit: "epic" };
}

function overrunReason(h: HealthInput): GoalPlanReason | null {
  if (h.overrunDays == null) return null;
  const parts = [
    h.epics.afterTarget.length ? `${h.epics.afterTarget.length} epic` : "",
    h.items.afterTarget ? `${h.items.afterTarget} việc` : "",
  ].filter(Boolean);
  const detail = parts.length ? ` (${parts.join(", ")} vượt mốc)` : "";
  return { code: "OVERRUN", text: `Kế hoạch kết thúc sau ngày mục tiêu ${h.overrunDays} ngày${detail}`, tone: "danger" };
}

function targetPassedReason(h: HealthInput): GoalPlanReason | null {
  if (!h.target || h.target >= h.today) return null;
  const rest = remainingWork(h);
  if (rest.count <= 0) return null;
  const late = daysBetween(h.today, h.target);
  return {
    code: "TARGET_PASSED",
    text: `Đã quá ngày mục tiêu ${late} ngày, còn ${rest.count} ${rest.unit} chưa xong`,
    tone: "danger",
  };
}

/** Còn < 15% thời gian goal (tính từ ngày bắt đầu goal, thiếu thì từ đầu kế hoạch) mà tiến độ < 70%. */
function timePressureReason(h: HealthInput): GoalPlanReason | null {
  const start = toDay(h.goal.startDate) ?? h.plannedStart;
  if (!h.target || !start || h.target <= start || h.today < start || h.today > h.target) return null;
  const rest = remainingWork(h);
  if (rest.count <= 0) return null;
  const left = daysBetween(h.target, h.today);
  const pct = h.progressPct ?? 0;
  if (left / daysBetween(h.target, start) >= PLAN_TIME_LEFT_RISK_RATIO || pct >= PLAN_PROGRESS_RISK_PCT) return null;
  const when = left === 0 ? "Hôm nay là ngày mục tiêu" : `Còn ${left} ngày tới mục tiêu`;
  const progress = h.progressPct == null ? "epic chưa có việc nào" : `mới xong ${pct}% việc`;
  return { code: "TIME_PRESSURE", text: `${when} nhưng ${progress}`, tone: "warning" };
}

function noPlanReasons(h: HealthInput): GoalPlanReason[] {
  if (h.epics.count === 0) return [{ code: "NO_EPICS", text: "Chưa có epic nào gắn goal này", tone: "warning" }];
  return [{ code: "NO_DATES", text: "Epic và việc chưa có ngày nào — chưa lên kế hoạch", tone: "warning" }];
}

function riskReasons(h: HealthInput): GoalPlanReason[] {
  const undated = h.epics.withoutDates.length;
  const list: (GoalPlanReason | null)[] = [
    h.items.overdue ? { code: "OVERDUE", text: `${h.items.overdue} việc quá hạn`, tone: "warning" } : null,
    timePressureReason(h),
    undated ? { code: "EPICS_UNDATED", text: `${undated} epic chưa có ngày`, tone: "warning" } : null,
    h.items.unscheduled
      ? { code: "ITEMS_UNSCHEDULED", text: `${h.items.unscheduled} việc chưa lên lịch`, tone: "warning" }
      : null,
  ];
  return list.filter((r): r is GoalPlanReason => r !== null);
}

/** Ghi chú không đổi health: việc chưa giao người, goal chưa có ngày mục tiêu. */
function infoReasons(h: HealthInput): GoalPlanReason[] {
  const list: GoalPlanReason[] = [];
  if (h.items.unassigned) {
    list.push({ code: "ITEMS_UNASSIGNED", text: `${h.items.unassigned} việc chưa giao người`, tone: "info" });
  }
  if (!h.target && h.epics.count > 0) {
    list.push({ code: "NO_TARGET", text: "Goal chưa có ngày mục tiêu — chưa so được kế hoạch", tone: "info" });
  }
  return list;
}

function assessHealth(h: HealthInput): { health: GoalPlanHealth; reasons: GoalPlanReason[] } {
  const noPlan = h.epics.count === 0 || (h.epics.withAnyDate === 0 && h.items.scheduled === 0);
  if (noPlan) {
    const passed = h.epics.count > 0 ? targetPassedReason(h) : null;
    return { health: "NO_PLAN", reasons: [...noPlanReasons(h), ...(passed ? [passed] : []), ...infoReasons(h)] };
  }
  const off = [overrunReason(h), targetPassedReason(h)].filter((r): r is GoalPlanReason => r !== null);
  const risks = riskReasons(h);
  const health: GoalPlanHealth = off.length ? "OFF_PLAN" : risks.length ? "AT_RISK" : "ON_PLAN";
  return { health, reasons: [...off, ...risks, ...infoReasons(h)] };
}

/** today = UTC-midnight của ngày lịch VN (vnDateOnly()). */
export function analyzeGoalPlan(
  goal: PlanGoalInput,
  epics: readonly PlanEpicInput[],
  items: readonly PlanItemInput[],
  today: Date,
): GoalPlanAnalysis {
  const day = toDay(today) ?? today;
  const target = toDay(goal.endDate);
  const goalEpics = epics.filter((e) => e.goalId === goal.id);
  const epicIds = new Set(goalEpics.map((e) => e.id));
  const goalItems = items.filter((i) => i.parentId != null && epicIds.has(i.parentId));

  const ef = epicFacts(goalEpics, target);
  const itf = itemFacts(goalItems, target, day);
  const allDays = [...ef.days, ...itf.days];
  const plannedStart = minDay(allDays);
  const plannedEnd = maxDay(allDays);
  const overrun = target && plannedEnd ? daysBetween(plannedEnd, target) : 0;
  const overrunDays = overrun > 0 ? overrun : null;
  const progressPct = itf.count ? Math.round((itf.done / itf.count) * 100) : null;

  const { health, reasons } = assessHealth({
    goal, today: day, target, plannedStart, overrunDays, progressPct, epics: ef, items: itf,
  });

  return {
    goalId: goal.id,
    epics: ef.count,
    epicsDone: ef.done,
    items: itf.count,
    itemsDone: itf.done,
    itemsInProgress: itf.inProgress,
    progressPct,
    plannedStart,
    plannedEnd,
    overrunDays,
    epicsWithoutDates: ef.withoutDates,
    epicsAfterTarget: ef.afterTarget,
    itemsAfterTarget: itf.afterTarget,
    itemsUnscheduled: itf.unscheduled,
    itemsUnassigned: itf.unassigned,
    itemsOverdue: itf.overdue,
    estimateHours: { total: round2(itf.estimateTotal), done: round2(itf.estimateDone) },
    health,
    reasons: reasons.map((r) => r.text),
    reasonDetails: reasons,
    daysToTarget: target ? daysBetween(target, day) : null,
  };
}
