// Mô hình BẢNG GIAI ĐOẠN của tab Roadmap (space Scrum) — THUẦN (không React, không Prisma) → kiểm bằng node:test.
// Luồng: mỗi epic → 1 thẻ (cột chọn tay hoặc tự xếp, tiến độ việc con) → lọc (tìm / người / đã xong) → hàng theo goal
// (hoặc 1 hàng "tất cả") × cột Đang làm · Tiếp theo · Sau này · Chưa lên lịch (+ "Đã xong" khi bật) → xếp thứ tự.
// Việc CÒN Ở DISCOVERY (Cần quyết định / Tiếp theo / Để sau) không lên thẻ, không tính tiến độ / tự xếp — chỉ đếm thành
// chip "+N trong Discovery".

import type { TimelineGoal } from "@/lib/goal-types";
import { NO_GOAL_KEY, rankGoalsByRelevance } from "@/lib/timeline-goal-focus";
import { isPendingStage } from "@/lib/work-item-stage";
import {
  NO_ASSIGNEE,
  ROADMAP_STAGES,
  type RoadmapBoard,
  type RoadmapCard,
  type RoadmapData,
  type RoadmapEpic,
  type RoadmapFilters,
  type RoadmapGroup,
  type RoadmapItem,
  type RoadmapLane,
  type RoadmapStage,
  type RoadmapStageReason,
} from "@/lib/product-roadmap-types";

const NO_GOAL_TITLE = "Chưa gắn goal";
const ALL_LANE_KEY = "all";
const ALL_TITLE = "Tất cả epic";
const STATUS_ORDER: Record<string, number> = { IN_PROGRESS: 0, IN_REVIEW: 0, BLOCKED: 0, TODO: 1, DONE: 2, CANCELLED: 3 };

export const isDoneStatus = (status: string): boolean => status === "DONE";

/**
 * Cột TỰ XẾP của 1 epic (roadmapStage = null): epic đang thực hiện / có việc trong sprint đang chạy → Đang làm;
 * có ngày kết thúc / có việc trong sprint sắp tới → Tiếp theo; còn lại → Chưa lên lịch. Không bao giờ tự xếp "Sau này".
 * `children` = việc con đã quyết định làm (việc chưa quyết định không được tính).
 */
export function deriveRoadmapStage(
  epic: Pick<RoadmapEpic, "status" | "endDate">,
  children: readonly Pick<RoadmapItem, "sprintStatus">[],
): { stage: RoadmapStage; reason: RoadmapStageReason } {
  if (epic.status === "IN_PROGRESS") return { stage: "NOW", reason: "epic-in-progress" };
  if (children.some((c) => c.sprintStatus === "ACTIVE")) return { stage: "NOW", reason: "active-sprint" };
  if (epic.endDate) return { stage: "NEXT", reason: "end-date" };
  if (children.some((c) => c.sprintStatus === "PLANNING")) return { stage: "NEXT", reason: "planned-sprint" };
  return { stage: "UNSCHEDULED", reason: "nothing" };
}

/** Cột đang hiện: chọn tay thắng, không thì tự xếp. */
export function roadmapStageOf(
  epic: Pick<RoadmapEpic, "status" | "endDate" | "roadmapStage">,
  children: readonly Pick<RoadmapItem, "sprintStatus">[],
): { stage: RoadmapStage; reason: RoadmapStageReason } {
  return epic.roadmapStage ? { stage: epic.roadmapStage, reason: "manual" } : deriveRoadmapStage(epic, children);
}

const keyCompare = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "", "vi", { numeric: true });

/** Thứ tự trong 1 cột: đã xếp tay (roadmapRank tăng dần) → ngày kết thúc gần trước → theo mã. */
export function compareCards(a: RoadmapCard, b: RoadmapCard): number {
  const ar = a.epic.roadmapRank;
  const br = b.epic.roadmapRank;
  if (ar !== null || br !== null) {
    if (ar === null) return 1;
    if (br === null) return -1;
    if (ar !== br) return ar - br;
  }
  const at = a.epic.endDate?.getTime() ?? Number.POSITIVE_INFINITY;
  const bt = b.epic.endDate?.getTime() ?? Number.POSITIVE_INFINITY;
  if (at !== bt) return at < bt ? -1 : 1;
  return keyCompare(a.epic.key, b.epic.key) || a.epic.title.localeCompare(b.epic.title, "vi");
}

const compareChildren = (a: RoadmapItem, b: RoadmapItem) => (STATUS_ORDER[a.status] ?? 1) - (STATUS_ORDER[b.status] ?? 1);

/** 1 thẻ / epic (chưa lọc). Việc con giữ thứ tự backlog trong cùng trạng thái: đang làm → cần làm → xong. */
export function buildRoadmapCards(data: Pick<RoadmapData, "epics" | "items">): RoadmapCard[] {
  const committedOf = new Map<string, RoadmapItem[]>();
  const pendingOf = new Map<string, number>();
  for (const item of data.items) {
    if (isPendingStage(item.stage)) pendingOf.set(item.parentId, (pendingOf.get(item.parentId) ?? 0) + 1);
    else committedOf.set(item.parentId, [...(committedOf.get(item.parentId) ?? []), item]);
  }
  return data.epics
    .filter((epic) => !isPendingStage(epic.stage))
    .map((epic) => {
      const children = [...(committedOf.get(epic.id) ?? [])].sort(compareChildren);
      const { stage, reason } = roadmapStageOf(epic, children);
      return {
        epic,
        stage,
        reason,
        children,
        progress: {
          total: children.length,
          done: children.filter((c) => isDoneStatus(c.status)).length,
          inProgress: children.filter((c) => c.status === "IN_PROGRESS").length,
          pending: pendingOf.get(epic.id) ?? 0,
        },
        done: isDoneStatus(epic.status),
      };
    });
}

/**
 * Bộ lọc tìm / người (dùng chung cho bảng giai đoạn và dòng thời gian).
 */
export function roadmapCardMatcher(f: RoadmapFilters): (card: RoadmapCard) => boolean {
  const q = f.q.trim().toLowerCase();
  const assignees = new Set(f.assignees);
  const text = (x: { title: string; key: string | null }) =>
    !q || x.title.toLowerCase().includes(q) || (x.key?.toLowerCase().includes(q) ?? false);
  const person = (x: { assignee: { id: string } | null }) => assignees.size === 0 || assignees.has(x.assignee?.id ?? NO_ASSIGNEE);
  /** Thẻ khớp khi chính epic hoặc ≥1 việc con khớp (tìm / người). */
  return (card: RoadmapCard) =>
    (text(card.epic) || card.children.some(text)) && (person(card.epic) || card.children.some(person));
}

/** Không được xem Goals (OGS-267: chỉ CEO) → hàng theo goal tự chuyển sang không nhóm. */
export function effectiveGroup(group: RoadmapGroup, canViewGoals: boolean): RoadmapGroup {
  return group === "goal" && !canViewGoals ? "none" : group;
}

const emptyCells = (): Record<RoadmapStage, RoadmapCard[]> => ({ NOW: [], NEXT: [], LATER: [], UNSCHEDULED: [] });

function toLane(key: string, kind: RoadmapLane["kind"], title: string, goal: TimelineGoal | null, cards: RoadmapCard[]): RoadmapLane {
  const cells = emptyCells();
  const done: RoadmapCard[] = [];
  for (const card of cards) (card.done ? done : cells[card.stage]).push(card);
  for (const stage of ROADMAP_STAGES) cells[stage].sort(compareCards);
  done.sort(compareCards);
  return { key, kind, title, goal, cells, done, count: cards.length };
}

function goalLanes(cards: RoadmapCard[], goals: readonly TimelineGoal[], today: Date): RoadmapLane[] {
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const byGoal = new Map<string, RoadmapCard[]>();
  for (const card of cards) {
    const key = card.epic.goalId && goalById.has(card.epic.goalId) ? card.epic.goalId : NO_GOAL_KEY;
    byGoal.set(key, [...(byGoal.get(key) ?? []), card]);
  }
  const ranked = rankGoalsByRelevance(goals.filter((g) => byGoal.has(g.id)), today);
  const lanes = ranked.map((g) => toLane(g.id, "goal", g.title, g, byGoal.get(g.id) ?? []));
  const none = byGoal.get(NO_GOAL_KEY);
  if (none) lanes.push(toLane(NO_GOAL_KEY, "no-goal", NO_GOAL_TITLE, null, none));
  return lanes;
}

export interface RoadmapBoardInput {
  data: Pick<RoadmapData, "epics" | "items" | "goals" | "canViewGoals">;
  filters: RoadmapFilters;
  /** UTC-midnight ngày lịch VN (vnDateOnly()) — xếp hàng goal theo độ liên quan. */
  today: Date;
}

export function buildRoadmapBoard({ data, filters, today }: RoadmapBoardInput): RoadmapBoard {
  const matches = roadmapCardMatcher(filters);
  const matching = buildRoadmapCards(data).filter(matches);
  const hiddenDoneEpics = filters.showDone ? 0 : matching.filter((c) => c.done).length;
  const cards = filters.showDone ? matching : matching.filter((c) => !c.done);

  const group = effectiveGroup(filters.group, data.canViewGoals);
  const lanes =
    cards.length === 0
      ? []
      : group === "goal"
        ? goalLanes(cards, data.goals ?? [], today)
        : [toLane(ALL_LANE_KEY, "all", ALL_TITLE, null, cards)];

  const perStage = Object.fromEntries(ROADMAP_STAGES.map((s) => [s, 0])) as Record<RoadmapStage, number>;
  for (const card of cards) if (!card.done) perStage[card.stage]++;
  return {
    lanes,
    totals: {
      epics: cards.length,
      items: cards.reduce((n, c) => n + c.progress.total, 0),
      doneItems: cards.reduce((n, c) => n + c.progress.done, 0),
      hiddenDoneEpics,
      perStage,
      doneEpics: cards.filter((c) => c.done).length,
    },
  };
}
