// Mô hình "DÒNG THỜI GIAN" của tab Roadmap — THUẦN (không React, không Prisma) → kiểm bằng node:test.
// Luồng: mỗi epic → 1 thẻ (buildRoadmapCards: tiến độ việc con đã quyết định) → lọc (tìm / người / đã xong, như bảng) →
// lịch theo THÁNG (epicSchedule) + sức khoẻ (epicHealth) → làn theo goal / sản phẩm → thanh xếp hàng không chồng nhau
// (packRows). Epic chưa có ngày nào → kệ "Chưa lên lịch". Mốc: ngày mục tiêu của goal + ngày phát hành release.

import type { TimelineGoal } from "@/lib/goal-types";
import { buildRoadmapCards, roadmapCardMatcher } from "@/lib/product-roadmap";
import type { RoadmapCard, RoadmapData, RoadmapFilters, RoadmapRelease } from "@/lib/product-roadmap-types";
import {
  axisFraction,
  firstDayDate,
  lastDayDate,
  monthLabel,
  monthOfDate,
  monthOfInstant,
  monthPosition,
  type MonthIndex,
  type RoadmapAxis,
} from "@/lib/roadmap-months";
import type { RoadmapLaneMode } from "@/lib/roadmap-view-params";
import { NO_GOAL_KEY, rankGoalsByRelevance } from "@/lib/timeline-goal-focus";

const MS_DAY = 86_400_000;
export const NO_PRODUCT_LANE_KEY = "__no_product";
const NO_GOAL_TITLE = "Chưa gắn goal";
const NO_PRODUCT_TITLE = "Chưa có sản phẩm";
/** "Chậm": đã qua ≥ 50% thời gian và phần việc xong kém phần thời gian ≥ 35 điểm. */
const BEHIND_MIN_ELAPSED = 0.5;
const BEHIND_GAP = 0.35;

export type EpicHealth = "on-track" | "behind" | "overdue" | "not-started" | "done";
export const EPIC_HEALTHS: readonly EpicHealth[] = ["on-track", "behind", "overdue", "not-started", "done"];
export const EPIC_HEALTH_LABEL: Record<EpicHealth, string> = {
  "on-track": "Đúng tiến độ",
  behind: "Chậm tiến độ",
  overdue: "Quá hạn",
  "not-started": "Chưa bắt đầu",
  done: "Đã xong",
};

/** Đầu thanh lấy từ: ngày bắt đầu của epic / sprint sớm nhất của việc con / tháng tạo epic / tháng kết thúc. */
export type StartSource = "epic" | "sprint" | "created" | "end";
/** Cuối thanh lấy từ: ngày kết thúc / hạn của epic / sprint muộn nhất của việc con / tháng bắt đầu. */
export type EndSource = "epic" | "deadline" | "sprint" | "start";

export interface EpicSchedule {
  start: MonthIndex;
  end: MonthIndex;
  /** Ngày đầu / cuối thật — dùng đánh giá tiến độ, quá hạn. */
  startDay: Date;
  endDay: Date;
  startFrom: StartSource;
  endFrom: EndSource;
  /** Epic tự có ngày bắt đầu / kết thúc ("Bỏ lịch" xoá 2 ngày này). */
  own: boolean;
}

const earliest = (ds: Date[]): Date | null => (ds.length ? ds.reduce((a, b) => (a <= b ? a : b)) : null);
const latest = (ds: Date[]): Date | null => (ds.length ? ds.reduce((a, b) => (a >= b ? a : b)) : null);

/**
 * Lịch của 1 epic: đầu = ngày bắt đầu → sprint sớm nhất của việc con → tháng tạo epic; cuối = ngày kết thúc → hạn →
 * sprint muộn nhất của việc con → cuối tháng bắt đầu. Không có ngày nào (chỉ có ngày tạo) → null (chưa lên lịch).
 */
export function epicSchedule(card: Pick<RoadmapCard, "epic" | "children">): EpicSchedule | null {
  const { epic, children } = card;
  const sprintStart = earliest(children.flatMap((c) => (c.sprintStart ? [c.sprintStart] : [])));
  const sprintEnd = latest(children.flatMap((c) => (c.sprintEnd ? [c.sprintEnd] : [])));
  const startDate = epic.startDate ?? sprintStart;
  const endDate = epic.endDate ?? epic.deadline ?? sprintEnd;
  const start: { day: Date; from: StartSource } | null = startDate
    ? { day: startDate, from: epic.startDate ? "epic" : "sprint" }
    : endDate
      ? startFromCreated(epic.createdAt, endDate)
      : null;
  if (!start) return null;
  const end: { day: Date; from: EndSource } = endDate
    ? { day: endDate, from: epic.endDate ? "epic" : epic.deadline ? "deadline" : "sprint" }
    : { day: lastDayDate(monthOfDate(start.day)), from: "start" };
  // updateEpic không ép bắt đầu ≤ kết thúc → thanh ngược vẫn phủ cả 2 đầu.
  const [a, b] = start.day <= end.day ? [start.day, end.day] : [end.day, start.day];
  return { start: monthOfDate(a), end: monthOfDate(b), startDay: a, endDay: b, startFrom: start.from, endFrom: end.from, own: !!(epic.startDate || epic.endDate) };
}

/** Chỉ có ngày cuối → đầu tháng tạo epic (tạo sau tháng kết thúc → đầu tháng kết thúc). */
function startFromCreated(createdAt: Date, endDay: Date): { day: Date; from: StartSource } {
  const created = monthOfInstant(createdAt);
  const endMonth = monthOfDate(endDay);
  return created <= endMonth ? { day: firstDayDate(created), from: "created" } : { day: firstDayDate(endMonth), from: "end" };
}

export interface HealthInfo {
  health: EpicHealth;
  /** Câu giải thích (popover, aria-label). */
  reason: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Sức khoẻ: xong → quá hạn (hết ngày cuối) → chưa bắt đầu (chưa tới đầu, chưa động) → chậm → đúng tiến độ. */
export function epicHealth(card: Pick<RoadmapCard, "epic" | "progress" | "done">, s: EpicSchedule, today: Date): HealthInfo {
  if (card.done) return { health: "done", reason: "Epic đã xong" };
  const { total, done, inProgress } = card.progress;
  if (s.endDay < today) {
    const days = Math.round((today.getTime() - s.endDay.getTime()) / MS_DAY);
    return { health: "overdue", reason: `Quá hạn ${days} ngày, mới xong ${done}/${total} việc` };
  }
  const untouched = card.epic.status === "TODO" && done === 0 && inProgress === 0;
  if (s.startDay > today && untouched) return { health: "not-started", reason: `Chưa bắt đầu — dự kiến từ ${monthLabel(s.start)}` };
  const spanDays = (s.endDay.getTime() - s.startDay.getTime()) / MS_DAY + 1;
  const elapsed = Math.min(1, Math.max(0, ((today.getTime() - s.startDay.getTime()) / MS_DAY + 1) / spanDays));
  const doneRatio = total > 0 ? done / total : 0;
  if (elapsed >= BEHIND_MIN_ELAPSED && elapsed - doneRatio >= BEHIND_GAP && (total > 0 || untouched)) {
    const work = total > 0 ? `mới xong ${pct(doneRatio)} việc` : "chưa bắt đầu việc nào";
    return { health: "behind", reason: `Chậm: đã qua ${pct(elapsed)} thời gian, ${work}` };
  }
  return { health: "on-track", reason: total > 0 ? `Đúng tiến độ: đã xong ${done}/${total} việc` : "Đúng tiến độ" };
}

export interface TimelineBar extends HealthInfo {
  card: RoadmapCard;
  schedule: EpicSchedule;
  /** Hàng trong làn (0 = trên cùng). */
  row: number;
}

export interface OutOfRange {
  count: number;
  /** Tháng gần trục nhất (nút "nhảy tới"). */
  nearest: MonthIndex | null;
}

export type TimelineLaneKind = "goal" | "no-goal" | "product" | "no-product";

export interface TimelineLane {
  key: string;
  kind: TimelineLaneKind;
  title: string;
  goal: TimelineGoal | null;
  /** Thanh nằm (một phần) trong trục, đã xếp hàng. */
  bars: TimelineBar[];
  rows: number;
  /** Mọi epic của làn (có lịch + chưa lên lịch). */
  count: number;
  unscheduled: number;
  before: OutOfRange;
  after: OutOfRange;
}

export interface ShelfItem {
  card: RoadmapCard;
  laneTitle: string;
}

export interface RoadmapMilestone {
  key: string;
  kind: "goal" | "release";
  label: string;
  date: Date;
  /** Vị trí 0–1 trên trục. */
  at: number;
  releaseStatus: RoadmapRelease["status"] | null;
}

export interface RoadmapTimelineTotals {
  epics: number;
  scheduled: number;
  unscheduled: number;
  items: number;
  doneItems: number;
  hiddenDoneEpics: number;
}

export interface RoadmapTimeline {
  lanes: TimelineLane[];
  shelf: ShelfItem[];
  milestones: RoadmapMilestone[];
  totals: RoadmapTimelineTotals;
}

/** Hàng cho từng khoảng [start, end] (tháng, tính cả 2 đầu): khoảng sau vào hàng đầu tiên đã trống. Input đã sắp xếp. */
export function packRows(spans: readonly { start: number; end: number }[]): { rows: number[]; count: number } {
  const rowEnds: number[] = [];
  const rows = spans.map((s) => {
    const free = rowEnds.findIndex((end) => end < s.start);
    if (free === -1) {
      rowEnds.push(s.end);
      return rowEnds.length - 1;
    }
    rowEnds[free] = s.end;
    return free;
  });
  return { rows, count: rowEnds.length };
}

interface LaneSeed {
  key: string;
  kind: TimelineLaneKind;
  title: string;
  goal: TimelineGoal | null;
  cards: RoadmapCard[];
}

function groupBy(cards: readonly RoadmapCard[], keyOf: (c: RoadmapCard) => string): Map<string, RoadmapCard[]> {
  const map = new Map<string, RoadmapCard[]>();
  for (const card of cards) map.set(keyOf(card), [...(map.get(keyOf(card)) ?? []), card]);
  return map;
}

function goalSeeds(cards: readonly RoadmapCard[], goals: readonly TimelineGoal[], today: Date): LaneSeed[] {
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const byGoal = groupBy(cards, (c) => (c.epic.goalId && goalById.has(c.epic.goalId) ? c.epic.goalId : NO_GOAL_KEY));
  const seeds: LaneSeed[] = rankGoalsByRelevance(goals.filter((g) => byGoal.has(g.id)), today)
    .map((g) => ({ key: g.id, kind: "goal", title: g.title, goal: g, cards: byGoal.get(g.id) ?? [] }));
  const none = byGoal.get(NO_GOAL_KEY);
  return none ? [...seeds, { key: NO_GOAL_KEY, kind: "no-goal", title: NO_GOAL_TITLE, goal: null, cards: none }] : seeds;
}

function productSeeds(cards: readonly RoadmapCard[]): LaneSeed[] {
  const byProduct = groupBy(cards, (c) => c.epic.product?.id ?? NO_PRODUCT_LANE_KEY);
  const seeds: LaneSeed[] = [...byProduct.entries()]
    .filter(([key]) => key !== NO_PRODUCT_LANE_KEY)
    .map(([key, list]) => ({ key, kind: "product" as const, title: list[0].epic.product?.name ?? "", goal: null, cards: list }))
    .sort((a, b) => a.title.localeCompare(b.title, "vi"));
  const none = byProduct.get(NO_PRODUCT_LANE_KEY);
  return none ? [...seeds, { key: NO_PRODUCT_LANE_KEY, kind: "no-product", title: NO_PRODUCT_TITLE, goal: null, cards: none }] : seeds;
}

const keyCompare = (a: RoadmapCard, b: RoadmapCard) =>
  (a.epic.key ?? "").localeCompare(b.epic.key ?? "", "vi", { numeric: true }) || a.epic.title.localeCompare(b.epic.title, "vi");

function toLane(seed: LaneSeed, axis: RoadmapAxis, today: Date, shelf: ShelfItem[]): TimelineLane {
  const axisEnd = axis.start + axis.months - 1;
  const visible: Omit<TimelineBar, "row">[] = [];
  const before: OutOfRange = { count: 0, nearest: null };
  const after: OutOfRange = { count: 0, nearest: null };
  let unscheduled = 0;
  for (const card of [...seed.cards].sort(keyCompare)) {
    const schedule = epicSchedule(card);
    if (!schedule) {
      unscheduled++;
      shelf.push({ card, laneTitle: seed.title });
    } else if (schedule.end < axis.start) {
      before.count++;
      before.nearest = Math.max(before.nearest ?? schedule.end, schedule.end);
    } else if (schedule.start > axisEnd) {
      after.count++;
      after.nearest = Math.min(after.nearest ?? schedule.start, schedule.start);
    } else {
      visible.push({ card, schedule, ...epicHealth(card, schedule, today) });
    }
  }
  const clip = (b: Omit<TimelineBar, "row">) => ({ start: Math.max(b.schedule.start, axis.start), end: Math.min(b.schedule.end, axisEnd) });
  visible.sort((a, b) => clip(a).start - clip(b).start || clip(a).end - clip(b).end || keyCompare(a.card, b.card));
  const packed = packRows(visible.map(clip));
  const bars = visible.map((b, i) => ({ ...b, row: packed.rows[i] }));
  return { key: seed.key, kind: seed.kind, title: seed.title, goal: seed.goal, bars, rows: packed.count, count: seed.cards.length, unscheduled, before, after };
}

function buildMilestones(goals: readonly TimelineGoal[], releases: readonly RoadmapRelease[], axis: RoadmapAxis): RoadmapMilestone[] {
  const inAxis = (date: Date) => {
    const at = axisFraction(axis, monthPosition(date));
    return at >= 0 && at <= 1 ? at : null;
  };
  const list: RoadmapMilestone[] = [];
  for (const g of goals) {
    const at = g.endDate ? inAxis(g.endDate) : null;
    if (g.endDate && at !== null) list.push({ key: `goal:${g.id}`, kind: "goal", label: g.title, date: g.endDate, at, releaseStatus: null });
  }
  for (const r of releases) {
    const at = inAxis(r.releaseDate);
    if (at !== null) list.push({ key: `release:${r.id}`, kind: "release", label: r.name, date: r.releaseDate, at, releaseStatus: r.status });
  }
  return list.sort((a, b) => a.at - b.at);
}

export interface RoadmapTimelineInput {
  data: Pick<RoadmapData, "epics" | "items" | "goals" | "releases">;
  filters: RoadmapFilters;
  /** Làn đã quy đổi theo quyền (effectiveLaneMode). */
  mode: RoadmapLaneMode;
  axis: RoadmapAxis;
  /** 00:00 UTC ngày lịch VN hôm nay. */
  today: Date;
}

export function buildRoadmapTimeline({ data, filters, mode, axis, today }: RoadmapTimelineInput): RoadmapTimeline {
  const matching = buildRoadmapCards(data).filter(roadmapCardMatcher(filters));
  const hiddenDoneEpics = filters.showDone ? 0 : matching.filter((c) => c.done).length;
  const cards = filters.showDone ? matching : matching.filter((c) => !c.done);
  const goals = data.goals ?? [];
  const seeds = mode === "goal" ? goalSeeds(cards, goals, today) : productSeeds(cards);
  const shelf: ShelfItem[] = [];
  const lanes = seeds.map((seed) => toLane(seed, axis, today, shelf));
  const goalIds = new Set(cards.map((c) => c.epic.goalId).filter(Boolean));
  return {
    lanes,
    shelf,
    milestones: buildMilestones(goals.filter((g) => goalIds.has(g.id)), data.releases, axis),
    totals: {
      epics: cards.length,
      scheduled: cards.length - shelf.length,
      unscheduled: shelf.length,
      items: cards.reduce((n, c) => n + c.progress.total, 0),
      doneItems: cards.reduce((n, c) => n + c.progress.done, 0),
      hiddenDoneEpics,
    },
  };
}
