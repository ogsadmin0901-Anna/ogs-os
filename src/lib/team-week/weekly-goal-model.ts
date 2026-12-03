// Goal tuần của dự án trên Calendar + tab Toàn đội (EXC-1797) — luật THUẦN (không db), dùng chung server + giao diện.
// Spec EXC-1797 §3–§8: Goal tuần của tuần X = plan ghi ở check-in tuần X−1 của dự án (EXC-1758); "Đạt" chỉ khi tuần X đã check-in.
// Người ↔ dự án (G1) cho hộp thoại Goal tuần: PIC của dự án HOẶC người làm việc trong tuần thuộc Epic của dự án. Tab Toàn đội
// (EXC-1840) chỉ gom theo việc thật — readableItemProjects.
// Test: weekly-goal-model.test.ts.

import { addDays, type Ymd } from "@/lib/calendar-time";
import { achievedOf } from "@/lib/projects/weekly-check-in-model";
import type { WeekPerson } from "@/lib/work-week/types";

// ---------- Chữ trên màn hình (spec mục 4–6) ----------

export const NO_DIRECTION = "Chưa có định hướng tuần";
export const NO_GOAL_GROUP = "Chưa có Goal tuần";
export const GOAL_LOAD_ERROR = "Không tải được Goal tuần, thử lại";

export const noProjectMessage = (name: string) => `Tuần này ${name} chưa gắn với dự án nào.`;

const dm = (ymd: Ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/** "Goal tuần · Nguyễn Văn B · 24/11–30/11" — hoặc "Goal tuần · <Tên dự án> · …" khi mở từ 1 dự án (EXC-1877). */
export function goalDialogTitle(name: string, weekStart: Ymd): string {
  return `Goal tuần · ${name} · ${dm(weekStart)}–${dm(addDays(weekStart, 6))}`;
}

/** "24/11–30/11" — nhãn tuần ngắn của nút đổi tuần (EXC-1877 mục 7). */
export const weekRangeLabel = (weekStart: Ymd): string => `${dm(weekStart)}–${dm(addDays(weekStart, 6))}`;

// ---------- Tuần ----------

/** Tuần lập plan cho tuần `weekStart` (check-in tuần trước liền kề). */
export const planWeekOf = (weekStart: Ymd): Ymd => addDays(weekStart, -7);

// ---------- Người ↔ dự án ----------

/** Việc (không phải subtask) đại diện của 1 dòng việc trong tuần: việc đó, hoặc việc cha của subtask. */
export function goalWorkItemIds(tasks: readonly { kind: "item" | "subtask"; id: string; parent: { id: string } | null }[]): string[] {
  const ids = new Set<string>();
  for (const t of tasks) {
    const id = t.kind === "subtask" ? t.parent?.id : t.id;
    if (id) ids.add(id);
  }
  return [...ids];
}

/** Đường lên Epic của 1 việc: chính nó / cha / ông là Epic của dự án nào (null = không phải Epic của dự án). */
export interface ItemEpicChain {
  selfProjectId: string | null;
  parentProjectId: string | null;
  grandparentProjectId: string | null;
}

/** Dự án của việc = Epic gần nhất trên đường cha (Epic → US → Task); không nằm trong Epic dự án nào → null. */
export function projectOfItem(chain: ItemEpicChain): string | null {
  return chain.selfProjectId ?? chain.parentProjectId ?? chain.grandparentProjectId ?? null;
}

/**
 * Mỗi người → các dự án người đó "có" Goal tuần (G1): PIC, hoặc có việc trong tuần thuộc Epic của dự án. Chỉ giữ dự án người xem
 * đọc được (`readable`) — dự án không đọc được thì ẩn hẳn (spec mục 7). Không trùng, giữ thứ tự gặp trước.
 */
export function linkPeopleToProjects(input: {
  personIds: readonly string[];
  /** Việc trong tuần của từng người (id việc — goalWorkItemIds). */
  personItems: ReadonlyMap<string, readonly string[]>;
  /** Việc → dự án (projectOfItem); việc không có trong map = không thuộc dự án. */
  itemProject: ReadonlyMap<string, string | null>;
  /** Dự án + PIC. */
  projects: readonly { id: string; ownerId: string | null }[];
  readable: ReadonlySet<string>;
}): Map<string, string[]> {
  const picOf = new Map<string, string[]>();
  for (const p of input.projects) {
    if (!p.ownerId) continue;
    picOf.set(p.ownerId, [...(picOf.get(p.ownerId) ?? []), p.id]);
  }
  const out = new Map<string, string[]>();
  for (const personId of input.personIds) {
    const set = new Set<string>();
    for (const id of picOf.get(personId) ?? []) set.add(id);
    for (const itemId of input.personItems.get(personId) ?? []) {
      const projectId = input.itemProject.get(itemId);
      if (projectId) set.add(projectId);
    }
    out.set(personId, [...set].filter((id) => input.readable.has(id)));
  }
  return out;
}

// ---------- Dữ liệu check-in → Goal tuần ----------

export interface GoalCheckInTargetSource {
  targetId: string | null;
  name: string;
  unit: string | null;
  planned: number | null;
  actualBefore: number | null;
  actualAfter: number | null;
  nextIncrease: number;
}

export interface GoalPlanItemSource {
  id: string;
  key: string;
  title: string;
  spaceId: string | null;
  status: string;
  /** Dự án hiện tại của US (Epic cha) — khác dự án của check-in = đã chuyển ra ngoài → bỏ (spec mục 8). */
  projectId: string | null;
  assignee: WeekPerson | null;
  /** Cờ rủi ro (EXC-1885) — tuỳ chọn, chỉ để hiện icon cờ trên dòng US. */
  atRisk?: boolean;
  riskNote?: string | null;
  typeName?: string | null;
}

export interface GoalCheckInSource {
  weekStart: Ymd;
  direction: string;
  targets: readonly GoalCheckInTargetSource[];
  planItems: readonly GoalPlanItemSource[];
}

export interface GoalProjectSource {
  id: string;
  name: string;
  spaceId: string;
  /** Check-in tuần X−1 (plan cho tuần đang xem); null = chưa có. */
  plan: GoalCheckInSource | null;
  /** Check-in của chính tuần đang xem; null = chưa check-in. */
  current: GoalCheckInSource | null;
}

export interface WeeklyGoalTarget {
  key: string;
  name: string;
  unit: string | null;
  /** Đặt tuần này = mức tăng ghi ở plan tuần trước; null = "—". */
  planned: number | null;
  /** Đạt (tuần đã check-in); null = "—". */
  achieved: number | null;
}

export interface WeeklyGoalItem {
  id: string;
  key: string;
  title: string;
  spaceId: string | null;
  status: string;
  done: boolean;
  assignee: WeekPerson | null;
  /** US của người đang xem Goal tuần. */
  mine: boolean;
  atRisk?: boolean;
  riskNote?: string | null;
  typeName?: string | null;
}

export interface WeeklyGoalProject {
  id: string;
  name: string;
  spaceId: string;
  /** Định hướng tuần (plan tuần trước); null = chưa có → "Chưa có định hướng tuần". */
  direction: string | null;
  /** Tuần đang xem đã check-in (mới có "Đạt"). */
  checkedIn: boolean;
  targets: WeeklyGoalTarget[];
  items: WeeklyGoalItem[];
  doneCount: number;
}

export interface PersonWeeklyGoal {
  person: WeekPerson;
  weekStart: Ymd;
  /** EXC-1877: chỉ lấy 1 dự án (bấm định hướng của nhóm dự án ở Toàn đội); null = mọi dự án của người đó. */
  projectId: string | null;
  projects: WeeklyGoalProject[];
}

const nameCollator = new Intl.Collator("vi", { sensitivity: "base", numeric: true });

/** Định hướng hiện được: chữ đã cắt khoảng trắng; trống → null. */
export const directionOf = (plan: Pick<GoalCheckInSource, "direction"> | null): string | null => plan?.direction.trim() || null;

/**
 * Bảng chỉ tiêu: theo thứ tự plan tuần trước, rồi chỉ tiêu chỉ có ở check-in tuần này. Đặt = mức tăng của plan (chưa có plan → "—",
 * spec mục 8); Đạt = số mới − số đầu tuần của check-in tuần này (chưa check-in → "—"). Khớp theo chỉ tiêu (chỉ tiêu đã xoá: theo tên).
 */
export function buildGoalTargets(plan: GoalCheckInSource | null, current: GoalCheckInSource | null): WeeklyGoalTarget[] {
  const keyOf = (t: GoalCheckInTargetSource) => (t.targetId ? `id:${t.targetId}` : `name:${t.name.trim().toLowerCase()}`);
  const rows = new Map<string, WeeklyGoalTarget>();
  for (const t of plan?.targets ?? []) {
    const key = keyOf(t);
    if (!rows.has(key)) rows.set(key, { key, name: t.name, unit: t.unit, planned: t.nextIncrease, achieved: null });
  }
  for (const t of current?.targets ?? []) {
    const key = keyOf(t);
    const achieved = achievedOf(t.actualBefore, t.actualAfter);
    const row = rows.get(key);
    if (row) row.achieved = achieved;
    else rows.set(key, { key, name: t.name, unit: t.unit, planned: null, achieved });
  }
  return [...rows.values()];
}

/** US đã chọn cho tuần: bỏ US đã chuyển ra khỏi dự án; US của người đang xem lên đầu, rồi chưa xong trước, rồi theo mã. */
export function buildGoalItems(projectId: string, plan: GoalCheckInSource | null, viewedPersonId: string): WeeklyGoalItem[] {
  const seen = new Set<string>();
  const items: WeeklyGoalItem[] = [];
  for (const p of plan?.planItems ?? []) {
    if (p.projectId !== projectId || seen.has(p.id)) continue;
    seen.add(p.id);
    items.push({
      id: p.id,
      key: p.key,
      title: p.title,
      spaceId: p.spaceId,
      status: p.status,
      done: p.status === "DONE",
      assignee: p.assignee,
      mine: p.assignee?.id === viewedPersonId,
      atRisk: p.atRisk,
      riskNote: p.riskNote,
      typeName: p.typeName,
    });
  }
  return items.sort(
    (a, b) => Number(b.mine) - Number(a.mine) || Number(a.done) - Number(b.done) || nameCollator.compare(a.key, b.key),
  );
}

/** 1 khối dự án trong hộp thoại Goal tuần. */
export function buildGoalProject(source: GoalProjectSource, viewedPersonId: string): WeeklyGoalProject {
  const items = buildGoalItems(source.id, source.plan, viewedPersonId);
  return {
    id: source.id,
    name: source.name,
    spaceId: source.spaceId,
    direction: directionOf(source.plan),
    checkedIn: source.current !== null,
    targets: buildGoalTargets(source.plan, source.current),
    items,
    doneCount: items.filter((i) => i.done).length,
  };
}

/** Dự án xếp theo tên A→Z (spec mục 4), trùng tên theo id cho ổn định. */
export function sortByProjectName<T extends { id: string; name: string }>(projects: readonly T[]): T[] {
  return [...projects].sort((a, b) => nameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ---------- Tab Toàn đội: gom nhóm ----------

export interface TeamGoalProject {
  id: string;
  name: string;
  spaceId: string;
  /** null = "Chưa có định hướng tuần". */
  direction: string | null;
  /** EXC-1877: có check-in tuần X−1 (plan cho tuần đang xem) = có Goal tuần; false → "Chưa có Goal tuần", không bấm được. */
  hasGoal: boolean;
}

/** Dòng định hướng ở đầu nhóm dự án của 1 người (Toàn đội · Theo người, EXC-1877 mục 7). */
export function projectGoalLine(project: Pick<TeamGoalProject, "direction" | "hasGoal">): { text: string; clickable: boolean } {
  if (!project.hasGoal) return { text: NO_GOAL_GROUP, clickable: false };
  return { text: project.direction ? `Định hướng: ${project.direction.replace(/\s+/g, " ")}` : NO_DIRECTION, clickable: true };
}

/**
 * Phần dự án gửi kèm tab Toàn đội (lấy gộp 1 lần cho cả tuần). EXC-1840: chỉ dự án có việc thật trong tuần (không nối PIC — G2),
 * gom theo người / theo dự án ở src/lib/team-week/model.ts.
 */
export interface TeamWeekGoals {
  /** Dự án người xem đọc được, có việc trong tuần. */
  projects: TeamGoalProject[];
  /** id việc (goalWorkItemIds) → id dự án (Epic gần nhất); việc không có = không thuộc dự án / dự án không đọc được. */
  itemProjects: Record<string, string>;
}

/** Chỉ giữ việc thuộc dự án người xem đọc được (spec EXC-1840 mục 8). */
export function readableItemProjects(itemProject: ReadonlyMap<string, string | null>, readable: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [itemId, projectId] of itemProject) if (projectId && readable.has(projectId)) out[itemId] = projectId;
  return out;
}

/** Chữ của dải "Goal tuần:" trên Calendar — tên các dự án, không có → "Chưa có Goal tuần". */
export function goalStripLabel(projects: readonly { name: string }[]): string {
  return projects.length === 0 ? NO_GOAL_GROUP : projects.map((p) => p.name).join(" · ");
}
