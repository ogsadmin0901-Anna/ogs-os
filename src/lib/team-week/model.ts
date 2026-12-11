import type { Ymd } from "@/lib/calendar-time";
import { weekBurndown, weekWeight, weekWorkUnits, type BurndownPoint } from "@/lib/work-week/burndown";
import type { WeekPerson, WeekTask } from "@/lib/work-week/types";
import { sortByProjectName, type TeamGoalProject, type TeamWeekGoals } from "@/lib/team-week/weekly-goal-model";
import { withRiskFlagChange, type RiskFlagChange } from "@/lib/work-item-risk-model";

// Calendar → tab "Toàn đội" (owner 2026-10-30: "xem được công việc của toàn thể nhân viên … ontrack hay offtrack, risk …
// mỗi người 1 dòng"): mỗi người = % tuần + burndown NHƯ tab Công việc tuần (src/lib/work-week/burndown.ts — US = trung bình
// subtask, subtask có việc cha trong tuần không tính lại, chỉ phần làm trong tuần — việc xong từ trước tuần không tính) so với nhịp. THUẦN — test: model.test.ts.
//  - Off track: chậm hơn nhịp quá BEHIND_SLIGHT điểm %.
//  - Rủi ro: chậm trong ngưỡng, hoặc đúng nhịp nhưng có việc quá hạn.
//  - On track: đạt / vượt nhịp, không việc nào quá hạn.
//  - Chưa tới tuần (tuần sau) · Không có việc.

/** Chậm hơn nhịp quá ngưỡng này (điểm %) → Off track / "Chậm nhịp"; trong ngưỡng → Rủi ro / "Hơi chậm". */
export const BEHIND_SLIGHT = 10;

// EXC-1885: thêm cờ rủi ro (atRisk / riskNote / typeName) để dòng việc hiện icon cờ — KHÔNG tính vào trạng thái On track / Rủi ro.
export type TeamWeekTask = Pick<WeekTask, "kind" | "id" | "key" | "title" | "spaceId" | "parent" | "status" | "deadline" | "progress" | "history" | "startPercent" | "atRisk" | "riskNote" | "typeName"> & { weightMinutes?: number };

export interface TeamWeekMember {
  person: WeekPerson;
  /** null = không tải được tuần của người này. */
  tasks: TeamWeekTask[] | null;
}

export interface TeamWeekView {
  weekStart: Ymd;
  days: Ymd[];
  today: Ymd;
  members: TeamWeekMember[];
  /**
   * OGS-118: dòng của tài khoản agent (bot AI) — chỉ hiện khi bộ chuyển ở "Agent AI" / "Tất cả"; số liệu mặc định chỉ tính `members`
   * (người thật). Nhân viên không phải Admin: chỉ việc agent họ phụ trách / duyệt. Không có = [].
   */
  agents?: TeamWeekMember[];
  /** Dự án của từng việc + Goal tuần của dự án (EXC-1797, EXC-1840); null = không tải được → không gom theo dự án. */
  goals?: TeamWeekGoals | null;
}

export type TeamStatus = "off" | "risk" | "on" | "upcoming" | "idle";

export interface TeamMemberStats {
  status: TeamStatus;
  /** % tuần đã xong (null = không có việc). */
  percent: number | null;
  /** % nên xong tới hết hôm nay theo nhịp (null = tuần chưa tới). */
  expected: number | null;
  /** percent − expected (âm = chậm). */
  gap: number | null;
  points: BurndownPoint[];
  /** Đơn vị tính % (việc; subtask chỉ khi việc cha không có trong tuần; bỏ việc xong từ trước tuần). */
  units: TeamWeekTask[];
  /** Tổng trọng số giờ của người (gộp TB đội). */
  weight: number;
  doneCount: number;
  overdueCount: number;
}

export function isUnitDone(task: Pick<TeamWeekTask, "status" | "progress">): boolean {
  return task.status === "DONE" || task.progress >= 100;
}

export function isUnitOverdue(task: Pick<TeamWeekTask, "status" | "progress" | "deadline">, today: Ymd): boolean {
  return !!task.deadline && task.deadline < today && !isUnitDone(task);
}

function statusOf(percent: number | null, expected: number | null, overdue: number): TeamStatus {
  if (percent === null) return "idle";
  if (expected === null) return "upcoming";
  const gap = percent - expected;
  if (gap < -BEHIND_SLIGHT) return "off";
  return gap < 0 || overdue > 0 ? "risk" : "on";
}

/**
 * % tuần + trạng thái của 1 nhóm việc bất kỳ: 1 người, 1 dự án (việc của mọi người), 1 người trong 1 dự án — cùng 1 công thức
 * (EXC-1840 mục 5: dự án dùng đúng công thức của dòng người).
 */
export function groupStats(tasks: readonly TeamWeekTask[], days: readonly Ymd[], today: Ymd): TeamMemberStats {
  const units = weekWorkUnits(tasks);
  const bd = weekBurndown(units, days, today);
  const overdueCount = units.filter((t) => isUnitOverdue(t, today)).length;
  return {
    status: statusOf(bd.done, bd.expected, overdueCount),
    percent: bd.done,
    expected: bd.expected,
    gap: bd.done === null || bd.expected === null ? null : bd.done - bd.expected,
    points: bd.points,
    units,
    weight: weekWeight(units),
    doneCount: units.filter(isUnitDone).length,
    overdueCount,
  };
}

/** Tên cũ — dòng người. */
export const memberStats = groupStats;

const STATUS_ORDER: Record<TeamStatus, number> = { off: 0, risk: 1, on: 2, upcoming: 3, idle: 4 };
const nameCollator = new Intl.Collator("vi", { sensitivity: "base" });

export interface TeamRow {
  member: TeamWeekMember;
  stats: TeamMemberStats;
}

/** Dòng cần chú ý nhất lên đầu: Off track → Rủi ro → On track → chưa tới tuần → không có việc; cùng nhóm: chậm nhiều hơn trước. */
const compareRows = (a: TeamRow, b: TeamRow) =>
  STATUS_ORDER[a.stats.status] - STATUS_ORDER[b.stats.status] ||
  (a.stats.gap ?? 0) - (b.stats.gap ?? 0) ||
  nameCollator.compare(a.member.person.name, b.member.person.name);

export function buildTeamRows(view: Pick<TeamWeekView, "members" | "days" | "today">): TeamRow[] {
  return view.members.map((member) => ({ member, stats: groupStats(member.tasks ?? [], view.days, view.today) })).sort(compareRows);
}

export type TeamFilter = "all" | "off" | "risk" | "on";

type WithStatus = { stats: { status: TeamStatus } };

/** Chế độ người: lọc theo trạng thái người; chế độ dự án: lọc theo trạng thái dự án (EXC-1840 G5). */
export function filterTeamRows<R extends WithStatus>(rows: readonly R[], filter: TeamFilter): R[] {
  return filter === "all" ? [...rows] : rows.filter((r) => r.stats.status === filter);
}

export function countByStatus(rows: readonly WithStatus[]): Record<TeamStatus, number> {
  const out: Record<TeamStatus, number> = { off: 0, risk: 0, on: 0, upcoming: 0, idle: 0 };
  for (const r of rows) out[r.stats.status] += 1;
  return out;
}

/** % TB của cả đội (chỉ người có việc) — null khi không ai có việc. */
export function teamAverage(rows: readonly TeamRow[]): number | null {
  const withWork = rows.flatMap((r) => (r.stats.percent === null ? [] : [{ percent: r.stats.percent, weight: r.stats.weight }]));
  if (withWork.length === 0) return null;
  // Gộp trọng số cả đội theo tổng giờ mỗi người; người không nhập giờ nào không vào TB. Không ai có giờ → trung bình cộng như cũ.
  const total = withWork.reduce((s, v) => s + v.weight, 0);
  if (total <= 0) return Math.round(withWork.reduce((s, v) => s + v.percent, 0) / withWork.length);
  return Math.round(withWork.reduce((s, v) => s + v.percent * v.weight, 0) / total);
}

/** Việc mở trong side panel khi bấm tên (subtask → việc cha). */
export function unitItemId(task: Pick<TeamWeekTask, "kind" | "id" | "parent">): string {
  return task.kind === "subtask" ? (task.parent?.id ?? task.id) : task.id;
}

/** Danh sách việc của 1 người: chưa xong trước → hạn sớm trước (không hạn xuống cuối) → mã. */
export function sortUnits(units: readonly TeamWeekTask[]): TeamWeekTask[] {
  return [...units].sort((a, b) => {
    const done = Number(isUnitDone(a)) - Number(isUnitDone(b));
    if (done !== 0) return done;
    if (a.deadline !== b.deadline) {
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return a.deadline < b.deadline ? -1 : 1;
    }
    return a.key.localeCompare(b.key, "vi", { numeric: true });
  });
}

// ---------- Gom theo người phụ trách / theo dự án (EXC-1840) ----------

export type TeamGroupMode = "person" | "project";

/** ?group=project → theo dự án; không có / lạ → theo người phụ trách (mặc định — spec mục 2). */
export function parseTeamGroup(raw: string | string[] | null | undefined): TeamGroupMode {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "project" ? "project" : "person";
}

export const NO_PROJECT_LABEL = "Không thuộc dự án";
export const IN_PROJECT_NOTE = "Chỉ tính việc trong dự án này";

/**
 * Dự án của 1 dòng việc: theo việc đại diện (subtask → việc cha; dự án = Epic gần nhất, tính sẵn trên server). null = không thuộc
 * dự án, hoặc dự án người xem không đọc được (spec mục 8: không thành dòng riêng → vào nhóm chung).
 */
export function taskProjectId(task: Pick<TeamWeekTask, "kind" | "id" | "parent">, goals: TeamWeekGoals | null | undefined): string | null {
  const itemId = task.kind === "subtask" ? task.parent?.id : task.id;
  return (itemId && goals?.itemProjects[itemId]) || null;
}

export interface ProjectBucket<T> {
  /** null = "Không thuộc dự án". */
  project: TeamGoalProject | null;
  items: T[];
}

/** Chia việc theo dự án: dự án A→Z, nhóm "Không thuộc dự án" luôn cuối (spec mục 7); giữ thứ tự việc trong nhóm. */
function bucketByProject<T extends Pick<TeamWeekTask, "kind" | "id" | "parent">>(
  tasks: readonly T[],
  goals: TeamWeekGoals | null | undefined,
): ProjectBucket<T>[] {
  const known = new Map((goals?.projects ?? []).map((p) => [p.id, p]));
  const byProject = new Map<string, T[]>();
  const none: T[] = [];
  for (const t of tasks) {
    const id = taskProjectId(t, goals);
    if (id && known.has(id)) byProject.set(id, [...(byProject.get(id) ?? []), t]);
    else none.push(t);
  }
  const groups = sortByProjectName([...byProject.keys()].map((id) => known.get(id)!)).map((project) => ({ project, items: byProject.get(project.id)! }));
  return none.length > 0 ? [...groups, { project: null, items: none }] : groups;
}

/** Dòng người (chế độ người) → mở ra: việc của người đó chia theo dự án, mỗi nhóm xếp như danh sách việc cũ (sortUnits). */
export function groupUnitsByProject(units: readonly TeamWeekTask[], goals: TeamWeekGoals | null | undefined): ProjectBucket<TeamWeekTask>[] {
  return bucketByProject(units, goals).map((g) => ({ project: g.project, items: sortUnits(g.items) }));
}

export interface TeamProjectRow {
  /** null = "Không thuộc dự án". */
  project: TeamGoalProject | null;
  /** % / trạng thái gộp mọi việc của dự án (của mọi người). */
  stats: TeamMemberStats;
  /** Người có việc trong dự án; % chỉ tính việc của người đó trong dự án. */
  people: TeamRow[];
}

/** 1 việc có thể nằm trong tuần của 2 người (vd việc cha + subtask) — gộp dự án chỉ tính 1 lần. */
function uniqueTasks(tasks: readonly TeamWeekTask[]): TeamWeekTask[] {
  const seen = new Set<string>();
  return tasks.filter((t) => {
    const key = `${t.kind}:${t.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Chế độ "Theo dự án": mỗi dự án có việc trong tuần = 1 dòng (A→Z, "Không thuộc dự án" cuối). Chỉ gom theo việc thật — PIC không có
 * việc trong dự án thì không hiện (G2); người tải lỗi không vào dự án nào. Dự án không còn gì phải làm trong tuần thì bỏ.
 */
export function buildProjectRows(view: Pick<TeamWeekView, "members" | "days" | "today" | "goals">): TeamProjectRow[] {
  const order: (TeamGoalProject | null)[] = [];
  const byKey = new Map<string, { project: TeamGoalProject | null; people: { member: TeamWeekMember; tasks: TeamWeekTask[] }[] }>();
  for (const member of view.members) {
    for (const g of bucketByProject(member.tasks ?? [], view.goals)) {
      const key = g.project?.id ?? "";
      let entry = byKey.get(key);
      if (!entry) {
        entry = { project: g.project, people: [] };
        byKey.set(key, entry);
        order.push(g.project);
      }
      entry.people.push({ member, tasks: g.items });
    }
  }
  const rows: TeamProjectRow[] = [];
  const projects = sortByProjectName(order.filter((p): p is TeamGoalProject => p !== null));
  for (const project of [...projects, ...(byKey.has("") ? [null] : [])]) {
    const entry = byKey.get(project?.id ?? "")!;
    const stats = groupStats(uniqueTasks(entry.people.flatMap((p) => p.tasks)), view.days, view.today);
    if (stats.units.length === 0) continue;
    const people = entry.people
      .map((p) => ({ member: p.member, stats: groupStats(p.tasks, view.days, view.today) }))
      .filter((r) => r.stats.units.length > 0)
      .sort(compareRows);
    rows.push({ project, stats, people });
  }
  return rows;
}

/** Cờ rủi ro vừa lưu trong panel (EXC-1885) → vá đúng việc ở mọi người có việc đó; không ai có → trả lại view cũ. */
export function teamViewWithRiskFlag(view: TeamWeekView, change: RiskFlagChange): TeamWeekView {
  let touched = false;
  const members = view.members.map((m) => {
    if (!m.tasks) return m;
    const tasks = withRiskFlagChange(m.tasks, change);
    if (tasks === m.tasks) return m;
    touched = true;
    return { ...m, tasks: [...tasks] };
  });
  return touched ? { ...view, members } : view;
}

// ---------- Người / Agent AI (OGS-118) ----------

/** Dòng theo bộ chuyển: Người = người thật (mặc định), Agent AI = tài khoản agent, Tất cả = cả hai. */
export function teamMembersOfKind(view: Pick<TeamWeekView, "members" | "agents">, kind: "people" | "agent" | "all"): TeamWeekMember[] {
  const agents = view.agents ?? [];
  if (kind === "agent") return [...agents];
  if (kind === "all") return [...view.members, ...agents];
  return [...view.members];
}

/** Số liệu tuần của nhóm dòng: việc xong / tổng việc (đơn vị tính %). */
export function weekDoneTotal(rows: readonly TeamRow[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const r of rows) {
    done += r.stats.doneCount;
    total += r.stats.units.length;
  }
  return { done, total };
}
