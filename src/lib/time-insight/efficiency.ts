import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import { weekUnits } from "@/lib/work-week/burndown";
import { MIN_JUDGED_DAYS, type DailyLoadReport } from "@/lib/time-insight/daily-load";
import { isClosedStatus } from "@/lib/work-item-status";

// Hiệu quả làm việc của 1 người trong tháng (tab "Phân bổ thời gian"). THUẦN — test: efficiency.test.ts.
// 5 chỉ số, mỗi chỉ số có công thức rõ ràng (UI hiện trong tooltip) + 1 dòng kết luận theo luật bên dưới. Không đủ dữ liệu
// thì nói "Chưa đủ dữ liệu" thay vì kết luận.
//  (a) Hoàn thành  = việc xếp lịch trong tháng đã chuyển Xong trong tháng ÷ việc xếp lịch trong tháng (bỏ việc đã xong
//      từ trước tháng). Đơn vị việc như Công việc tuần (weekUnits): subtask có việc cha cũng trong danh sách không tính lại.
//  (b) Tiến độ tăng = TB(% cuối tháng (hoặc hôm nay) − % đầu tháng) của các việc đó. % đầu tháng = snapshot gần nhất
//      trước ngày 1 (việc tạo trong tháng = 0%); việc không có số đầu / cuối không tính (báo "x/y việc có số liệu").
//  (c) Giờ xếp lịch so với ước tính = tổng giờ đã xếp lịch cho việc (mọi tháng, mọi người) ÷ ước tính; > 110% = vượt.
//  (d) Tỉ lệ thời gian cho việc = giờ làm việc (gắn việc + việc tự log) ÷ (giờ làm việc + giờ họp); khối "Bận" không tính.
//  (e) Quá hạn = việc giao cho người này có hạn trong tháng, hạn trước hôm nay, chưa Xong.
//  (f) Giờ làm mỗi ngày (daily-load.ts) = TB giờ trên lịch / ngày làm việc đã qua: trong mục tiêu (ngày đủ 5–6h, T7 quy
//      đổi) ổn, dưới thiếu; trên mục tiêu hoặc làm ngoài giờ công ty / ngày nghỉ → ghi nhận tốt (owner: "nhiều hơn hay
//      ngoài giờ thì note vào đánh giá cao").

export const ESTIMATE_TOLERANCE = 0.1;
/** Cần ít nhất chừng này phút gắn việc + 1 việc đã xếp lịch mới kết luận. */
export const MIN_TASK_MINUTES = 240;
/** Tỉ lệ hoàn thành / tiến độ chỉ được đánh giá khi đã qua ít nhất chừng này giờ làm của tháng. */
export const JUDGE_AFTER_ELAPSED = 0.5;
export const MIN_TASKS_FOR_RATE = 3;
export const COMPLETION_GOOD = 0.6;
export const COMPLETION_LOW = 0.3;
export const GAIN_GOOD = 20;
export const GAIN_LOW = 5;
export const TASK_SHARE_GOOD = 0.7;
export const TASK_SHARE_LOW = 0.5;
/** Lịch phủ dưới tỉ lệ này của giờ làm đã qua → nhắc số liệu có thể chưa đủ. */
export const COVERAGE_LOW = 0.4;
const LIST_CAP = 8;

export interface EfficiencyTask {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  /** Subtask → việc cha (để không tính lại khi việc cha cũng trong danh sách — weekUnits). */
  parent: { id: string; key: string; title: string } | null;
  status: string;
  /** % hiện tại. */
  progress: number;
  /** Có khối trên lịch của chính người này trong tháng. */
  scheduled: boolean;
  /** Giao cho người này. */
  assigned: boolean;
  deadline: Ymd | null;
  /** Chuyển Xong trong tháng. */
  doneInMonth: boolean;
  /** Đã Xong từ trước tháng. */
  doneBeforeMonth: boolean;
  /** % đầu tháng — null = không có số. */
  startPercent: number | null;
  /** % cuối tháng (tháng đang chạy: hiện tại) — null = không có số. */
  endPercent: number | null;
  estimateMinutes: number | null;
  /** Tổng phút đã xếp lịch cho việc (mọi tháng, mọi người). */
  scheduledTotalMinutes: number;
}

export interface EstimateRow {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  estimateMinutes: number;
  scheduledTotalMinutes: number;
  /** scheduledTotal ÷ estimate. */
  ratio: number;
  over: boolean;
}

export interface OverdueRow {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  deadline: Ymd;
  progress: number;
}

export type VerdictLevel = "good" | "watch" | "attention" | "insufficient";

export interface VerdictReason {
  tone: "good" | "warn" | "info";
  text: string;
  /** Cách tính của lý do này (nút ⓘ cạnh từng lý do — owner 2026-10-28: "chú thích cách tính vào lý do"). */
  how: { title: string; body: string };
}

export interface EfficiencyReport {
  completion: { scheduled: number; done: number; rate: number | null };
  progress: { units: number; measured: number; avgGain: number | null };
  estimate: { withEstimate: number; over: number; noEstimate: number; rows: EstimateRow[] };
  share: { taskMinutes: number; eventMinutes: number; busyMinutes: number; rate: number | null };
  overdue: { dueInMonth: number; doneOfDue: number; count: number; rows: OverdueRow[] };
  daily: DailyLoadReport;
  /** Lịch phủ bao nhiêu giờ làm đã qua (để biết số liệu có đủ không). */
  coverage: { busyMinutes: number; capacityMinutes: number; rate: number | null };
  /** Phần giờ làm của tháng đã qua (0..1). */
  elapsed: number;
  verdict: { level: VerdictLevel; label: string; reasons: VerdictReason[] };
}

export interface EfficiencyInput {
  tasks: readonly EfficiencyTask[];
  today: Ymd;
  minutes: { task: number; event: number; busy: number };
  /** Giờ làm đã qua của tháng + phần có sự kiện — chỉ từ ngày bắt đầu dùng lịch (daily-load.ts trackingStart). */
  elapsedCapacityMinutes: number;
  elapsedBusyMinutes: number;
  totalCapacityMinutes: number;
  daily: DailyLoadReport;
}

export const VERDICT_LABEL: Record<VerdictLevel, string> = {
  good: "Đang hiệu quả",
  watch: "Cần theo dõi",
  attention: "Cần chú ý",
  insufficient: "Chưa đủ dữ liệu",
};

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
const pct = (value: number) => `${Math.round(value * 100)}%`;
const hours = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10}h`;

function completionOf(units: readonly EfficiencyTask[]): EfficiencyReport["completion"] {
  const done = units.filter((t) => t.doneInMonth).length;
  return { scheduled: units.length, done, rate: ratio(done, units.length) };
}

function progressOf(units: readonly EfficiencyTask[]): EfficiencyReport["progress"] {
  const measured = units.filter((t) => t.startPercent !== null && t.endPercent !== null);
  const avgGain = measured.length
    ? Math.round(measured.reduce((sum, t) => sum + ((t.endPercent ?? 0) - (t.startPercent ?? 0)), 0) / measured.length)
    : null;
  return { units: units.length, measured: measured.length, avgGain };
}

function estimateOf(scheduled: readonly EfficiencyTask[]): EfficiencyReport["estimate"] {
  const rows: EstimateRow[] = scheduled.flatMap((t) => {
    if (t.estimateMinutes === null || t.estimateMinutes <= 0) return [];
    const r = t.scheduledTotalMinutes / t.estimateMinutes;
    return [{ kind: t.kind, id: t.id, key: t.key, title: t.title, estimateMinutes: t.estimateMinutes, scheduledTotalMinutes: t.scheduledTotalMinutes, ratio: r, over: r > 1 + ESTIMATE_TOLERANCE }];
  });
  const sorted = [...rows].sort((a, b) => b.ratio - a.ratio);
  return {
    withEstimate: rows.length,
    over: rows.filter((r) => r.over).length,
    noEstimate: scheduled.length - rows.length,
    rows: sorted.slice(0, LIST_CAP),
  };
}

function overdueOf(tasks: readonly EfficiencyTask[], today: Ymd, month: { from: Ymd; to: Ymd }): EfficiencyReport["overdue"] {
  const due = tasks.filter((t) => t.assigned && t.deadline !== null && t.deadline >= month.from && t.deadline <= month.to);
  const late = due
    .filter((t) => !isClosedStatus(t.status) && (t.deadline ?? "") < today)
    .sort((a, b) => ((a.deadline ?? "") < (b.deadline ?? "") ? -1 : 1));
  return {
    dueInMonth: due.length,
    doneOfDue: due.filter((t) => t.status === "DONE").length,
    count: late.length,
    rows: late.slice(0, LIST_CAP).map((t) => ({ kind: t.kind, id: t.id, key: t.key, title: t.title, deadline: t.deadline ?? "", progress: t.progress })),
  };
}

type Metrics = Omit<EfficiencyReport, "verdict">;

type ReasonKind =
  | "overdue"
  | "completion"
  | "progress"
  | "share"
  | "estimate"
  | "dailyAvg"
  | "dailyHigh"
  | "overtime"
  | "coverage"
  | "noOutcome"
  | "notStarted"
  | "tooLittle";

/** Cách tính từng loại lý do — cùng ngưỡng với luật bên dưới (không ghi số cứng ở UI). */
const HOW: Record<ReasonKind, VerdictReason["how"]> = {
  overdue: {
    title: "Việc quá hạn",
    body: "Việc / subtask giao cho người này, hạn chót trong tháng và trước hôm nay, chưa Xong. Có việc quá hạn là 1 cảnh báo.",
  },
  completion: {
    title: "Hoàn thành",
    body: `= việc xếp lịch đã chuyển Xong trong tháng ÷ việc xếp lịch trong tháng (cần ≥ ${MIN_TASKS_FOR_RATE} việc). ≥ ${pct(COMPLETION_GOOD)} là kết quả tốt; < ${pct(COMPLETION_LOW)} là cảnh báo (chỉ xét khi đã qua ≥ ${pct(JUDGE_AFTER_ELAPSED)} giờ làm của tháng).`,
  },
  progress: {
    title: "Tiến độ tăng",
    body: `= trung bình (% hiện tại hoặc cuối tháng − % đầu tháng) của các việc đã xếp lịch có số liệu (cần ≥ ${MIN_TASKS_FOR_RATE} việc). ≥ ${GAIN_GOOD} điểm là kết quả tốt; ≤ ${GAIN_LOW} điểm là cảnh báo (chỉ xét khi đã qua ≥ ${pct(JUDGE_AFTER_ELAPSED)} giờ làm của tháng).`,
  },
  share: {
    title: "Thời gian cho việc",
    body: `= giờ làm việc (sự kiện gắn việc + việc tự log) ÷ (giờ làm việc + giờ họp). ≥ ${pct(TASK_SHARE_GOOD)} là tốt; < ${pct(TASK_SHARE_LOW)} là cảnh báo. Khối “Bận” không tính.`,
  },
  estimate: {
    title: "Vượt ước tính",
    body: `Việc có ước tính mà tổng giờ đã xếp lịch (mọi tháng, mọi người) > ${pct(1 + ESTIMATE_TOLERANCE)} ước tính. Cảnh báo khi ≥ 2 việc và ≥ 1/3 số việc có ước tính bị vượt.`,
  },
  dailyAvg: {
    title: "Giờ làm mỗi ngày",
    body: `= trung bình giờ có sự kiện trên lịch / ngày làm việc đã qua, tính từ khi bắt đầu dùng lịch (cần ≥ ${MIN_JUDGED_DAYS} ngày; sự kiện chồng giờ gộp lại). Mục tiêu ngày đủ 5h–6h, ngày ngắn (T7) quy đổi theo tỉ lệ giờ làm. Dưới mục tiêu là cảnh báo; trên mục tiêu là kết quả tốt.`,
  },
  dailyHigh: {
    title: "Ngày làm nhiều",
    body: "Ngày làm việc đã qua có giờ trên lịch vượt mục tiêu của ngày đó (ngày đủ trên 6h, T7 quy đổi). Được ghi nhận là kết quả tốt.",
  },
  overtime: {
    title: "Làm ngoài giờ",
    body: "Giờ có sự kiện nằm ngoài giờ làm công ty của ngày đó (trước giờ bắt đầu, sau giờ tan — T7 sau giờ tan T7) hoặc vào ngày nghỉ. Được ghi nhận là kết quả tốt.",
  },
  coverage: {
    title: "Lịch phủ giờ làm",
    body: `= giờ làm đã qua có sự kiện ÷ giờ làm đã qua (từ khi bắt đầu dùng lịch). Dưới ${pct(COVERAGE_LOW)} thì số liệu có thể chưa đủ — chỉ là ghi chú, không tính cảnh báo.`,
  },
  noOutcome: {
    title: "Kết quả tốt",
    body: `“Đang hiệu quả” cần không có cảnh báo VÀ ít nhất 1 kết quả tốt: hoàn thành ≥ ${pct(COMPLETION_GOOD)}, tiến độ tăng ≥ ${GAIN_GOOD} điểm, làm nhiều hơn mục tiêu hoặc làm ngoài giờ.`,
  },
  notStarted: {
    title: "Chưa đủ dữ liệu",
    body: "Chưa có ngày làm việc nào đã qua kể từ khi người này bắt đầu dùng lịch (ngày công ty dùng lịch chính thức, hoặc sự kiện đầu tiên nếu muộn hơn).",
  },
  tooLittle: {
    title: "Chưa đủ dữ liệu",
    body: `Cần ≥ ${hours(MIN_TASK_MINUTES)} xếp lịch cho việc (gắn việc + việc tự log) và ít nhất 1 việc đã xếp lịch trong tháng mới kết luận.`,
  },
};

type DraftReason = VerdictReason & { outcome?: boolean };

const reason = (tone: VerdictReason["tone"], kind: ReasonKind, text: string, outcome = false): DraftReason => ({
  tone,
  text,
  how: HOW[kind],
  ...(outcome && { outcome }),
});

/**
 * Lý do về giờ làm mỗi ngày: TB trong mục tiêu (ngày đủ 5–6h, T7 quy đổi) ổn · dưới cảnh báo · trên / ngày làm nhiều /
 * ngoài giờ = ghi nhận tốt (tính là kết quả).
 */
function dailyReasons(daily: DailyLoadReport): DraftReason[] {
  const out: DraftReason[] = [];
  const judged = daily.judgedDays >= MIN_JUDGED_DAYS && daily.avgMinutes !== null && daily.avgTarget !== null;
  const avg = judged ? daily.avgMinutes : null;
  const target = daily.avgTarget;
  if (avg !== null && target) {
    const since = daily.fromDay ? ` từ ${formatDayMonth(daily.fromDay)}` : "";
    const text = `TB ${hours(avg)}/ngày làm việc trên lịch (${daily.judgedDays} ngày${since})`;
    const range = `${hours(target.minMinutes)}–${hours(target.maxMinutes)}`;
    if (avg < target.minMinutes) out.push(reason("warn", "dailyAvg", `${text} — dưới mục tiêu ${range}`));
    else if (avg > target.maxMinutes) out.push(reason("good", "dailyAvg", `${text} — làm nhiều, trên mục tiêu ${range}`, true));
    else out.push(reason("good", "dailyAvg", `${text} — đúng mục tiêu ${range}`));
  }
  // TB trên mục tiêu đã nói "làm nhiều" → không lặp; chưa đủ ngày để nói TB → vẫn ghi nhận từng ngày.
  if (daily.highDays > 0 && !(avg !== null && target && avg > target.maxMinutes)) {
    out.push(reason("good", "dailyHigh", `${daily.highDays} ngày làm nhiều hơn mục tiêu`, true));
  }
  if (daily.overtimeMinutes > 0) {
    out.push(reason("good", "overtime", `Làm ngoài giờ ${hours(daily.overtimeMinutes)} (${daily.overtimeDays} ngày) — ngoài giờ làm công ty hoặc ngày nghỉ`, true));
  }
  return out;
}

function insufficient(m: Metrics, kind: "notStarted" | "tooLittle", text: string): EfficiencyReport["verdict"] {
  const reasons: VerdictReason[] = [reason("info", kind, text)];
  if (m.overdue.count > 0) reasons.push(reason("warn", "overdue", `${m.overdue.count} việc quá hạn chưa xong`));
  return { level: "insufficient", label: VERDICT_LABEL.insufficient, reasons };
}

/**
 * Luật kết luận (giải thích được) — từng lý do kèm số.
 *  - Chưa đủ dữ liệu: chưa qua ngày làm nào (tính từ ngày bắt đầu dùng lịch) · < MIN_TASK_MINUTES gắn việc · chưa xếp lịch việc nào.
 *  - Cần chú ý: ≥ 2 cảnh báo · Đang hiệu quả: 0 cảnh báo VÀ có kết quả tốt (hoàn thành / tiến độ — tỉ lệ giờ cho việc
 *    thôi chưa đủ) · còn lại: Cần theo dõi.
 */
export function judge(m: Metrics, scheduledTasks: number): EfficiencyReport["verdict"] {
  if (m.coverage.capacityMinutes <= 0) return insufficient(m, "notStarted", "Chưa có ngày làm việc nào đã qua (tính từ khi bắt đầu dùng lịch) để đánh giá");
  if (m.share.taskMinutes < MIN_TASK_MINUTES || scheduledTasks === 0) {
    return insufficient(m, "tooLittle", `Mới có ${hours(m.share.taskMinutes)} xếp lịch cho việc trong tháng (cần ≥ ${hours(MIN_TASK_MINUTES)} để đánh giá)`);
  }
  const reasons: DraftReason[] = [];
  const judgeRates = m.elapsed >= JUDGE_AFTER_ELAPSED;
  const { completion, progress, share, estimate, overdue, coverage } = m;
  if (overdue.count > 0) reasons.push(reason("warn", "overdue", `${overdue.count} việc quá hạn chưa xong`));
  if (completion.rate !== null && completion.scheduled >= MIN_TASKS_FOR_RATE) {
    const text = `Hoàn thành ${completion.done}/${completion.scheduled} việc đã xếp lịch (${pct(completion.rate)})`;
    if (completion.rate >= COMPLETION_GOOD) reasons.push(reason("good", "completion", text, true));
    else if (judgeRates && completion.rate < COMPLETION_LOW) reasons.push(reason("warn", "completion", text));
  }
  if (progress.avgGain !== null && progress.measured >= MIN_TASKS_FOR_RATE) {
    const text = `Tiến độ TB tăng ${progress.avgGain} điểm %`;
    if (progress.avgGain >= GAIN_GOOD) reasons.push(reason("good", "progress", text, true));
    else if (judgeRates && progress.avgGain <= GAIN_LOW) reasons.push(reason("warn", "progress", `${text} — gần như đứng yên`));
  }
  if (share.rate !== null) {
    const text = `${pct(share.rate)} thời gian trên lịch dành cho việc`;
    if (share.rate >= TASK_SHARE_GOOD) reasons.push(reason("good", "share", text));
    else if (share.rate < TASK_SHARE_LOW) reasons.push(reason("warn", "share", `Chỉ ${text} — phần lớn là họp`));
  }
  if (estimate.over >= 2 && estimate.over * 3 >= estimate.withEstimate) {
    reasons.push(reason("warn", "estimate", `${estimate.over}/${estimate.withEstimate} việc có ước tính đã xếp lịch vượt ước tính`));
  }
  reasons.push(...dailyReasons(m.daily));
  if (coverage.rate !== null && coverage.rate < COVERAGE_LOW) {
    reasons.push(reason("info", "coverage", `Lịch chỉ phủ ${pct(coverage.rate)} giờ làm đã qua — số liệu có thể chưa phản ánh đủ`));
  }
  const warns = reasons.filter((r) => r.tone === "warn").length;
  const outcomes = reasons.filter((r) => r.outcome).length;
  if (warns === 0 && outcomes === 0) {
    reasons.push(reason("info", "noOutcome", `Chưa thấy kết quả rõ: cần ≥ ${MIN_TASKS_FOR_RATE} việc xếp lịch hoàn thành ≥ ${pct(COMPLETION_GOOD)} hoặc tiến độ TB tăng ≥ ${GAIN_GOOD} điểm`));
  }
  const level: VerdictLevel = warns >= 2 ? "attention" : warns === 0 && outcomes > 0 ? "good" : "watch";
  return { level, label: VERDICT_LABEL[level], reasons: reasons.map(({ tone, text, how }) => ({ tone, text, how })) };
}

/** 5 chỉ số + kết luận của tháng [month.from, month.to]. */
export function buildEfficiency(input: EfficiencyInput, month: { from: Ymd; to: Ymd }): EfficiencyReport {
  const scheduled = input.tasks.filter((t) => t.scheduled && !t.doneBeforeMonth);
  const units = weekUnits(scheduled);
  const metrics: Metrics = {
    completion: completionOf(units),
    progress: progressOf(units),
    estimate: estimateOf(scheduled),
    share: {
      taskMinutes: input.minutes.task,
      eventMinutes: input.minutes.event,
      busyMinutes: input.minutes.busy,
      rate: ratio(input.minutes.task, input.minutes.task + input.minutes.event),
    },
    overdue: overdueOf(input.tasks, input.today, month),
    daily: input.daily,
    coverage: {
      busyMinutes: input.elapsedBusyMinutes,
      capacityMinutes: input.elapsedCapacityMinutes,
      rate: ratio(input.elapsedBusyMinutes, input.elapsedCapacityMinutes),
    },
    elapsed: Math.min(1, ratio(input.elapsedCapacityMinutes, input.totalCapacityMinutes) ?? 0),
  };
  return { ...metrics, verdict: judge(metrics, units.length) };
}
