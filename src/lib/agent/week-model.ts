// Tiến độ tuần cho bot trợ lý (GET /api/agent/v1/week): tóm tắt đúng số của Calendar → "Toàn đội" (từng người) và "Theo sản phẩm"
// (từng sản phẩm) để AI viết bản tin. Tính toán do code Calendar làm (team-week/model buildTeamRows, product-week loadProductWeek) —
// ở đây chỉ chọn trường + đổi nhãn. THUẦN — có test.

import type { TeamStatus } from "@/lib/team-week/model";

/** Nhãn như màn Toàn đội. */
const STATUS_LABEL: Record<TeamStatus, string> = {
  off: "Off track",
  risk: "Rủi ro",
  on: "On track",
  upcoming: "Chưa tới tuần",
  idle: "Không có việc",
};

const GOAL_MAX = 160;

/** Phần TeamRow (src/lib/team-week/model.ts) cần dùng. */
export interface TeamRowInput {
  member: { person: { id: string; name: string } };
  stats: {
    status: TeamStatus;
    percent: number | null;
    expected: number | null;
    gap: number | null;
    unitCount: number;
    doneCount: number;
    overdueCount: number;
  };
}

export interface PersonWeekBrief {
  name: string;
  username: string | null;
  status: string;
  /** % tuần đã xong. */
  percent: number | null;
  /** So với nhịp (âm = thiếu N điểm %, dương = vượt). */
  gapPoints: number | null;
  tasks: number;
  done: number;
  overdue: number;
}

export interface TeamWeekBrief {
  /** TB đội (như "TB đội 55%"). */
  average: number | null;
  /** Nhịp nên xong tới hết hôm nay (%). */
  expected: number | null;
  /** Người có việc — đúng thứ tự màn Toàn đội (Off track → Rủi ro → On track, chậm nhiều trước). */
  people: PersonWeekBrief[];
  /** Người không có việc trong tuần. */
  noWork: string[];
}

export function summarizeTeamWeek(rows: readonly TeamRowInput[], usernames: ReadonlyMap<string, string>, average: number | null): TeamWeekBrief {
  const withWork = rows.filter((r) => r.stats.status !== "idle" && r.stats.unitCount > 0);
  return {
    average,
    expected: rows.find((r) => r.stats.expected !== null)?.stats.expected ?? null,
    people: withWork.map((r) => ({
      name: r.member.person.name,
      username: usernames.get(r.member.person.id) ?? null,
      status: STATUS_LABEL[r.stats.status],
      percent: r.stats.percent,
      gapPoints: r.stats.gap,
      tasks: r.stats.unitCount,
      done: r.stats.doneCount,
      overdue: r.stats.overdueCount,
    })),
    noWork: rows.filter((r) => !withWork.includes(r)).map((r) => r.member.person.name),
  };
}

/** Phần ProductWeekView (src/lib/product-week/types.ts) cần dùng. */
export interface ProductWeekInput {
  product: { id: string; name: string } | null;
  people: readonly { id: string }[];
  summary: { tasks: number; done: number; overdue: number; avgProgress: number | null; scheduledMinutes: number };
  sprintGoals: readonly { sprintName: string; spaceName: string; status: string; goal: string }[];
}

export interface ProductWeekBrief {
  name: string;
  /** Tiến độ trung bình cả tuần (như "71%"). */
  progressPct: number | null;
  tasks: number;
  done: number;
  overdue: number;
  people: number;
  scheduledHours: number;
  sprintGoals: { sprint: string; space: string; status: string; goal: string }[];
}

export function summarizeProductWeek(view: ProductWeekInput): ProductWeekBrief {
  return {
    name: view.product?.name ?? "Tất cả sản phẩm",
    progressPct: view.summary.avgProgress === null ? null : Math.round(view.summary.avgProgress),
    tasks: view.summary.tasks,
    done: view.summary.done,
    overdue: view.summary.overdue,
    people: view.people.length,
    scheduledHours: Math.round((view.summary.scheduledMinutes / 60) * 10) / 10,
    sprintGoals: view.sprintGoals
      .filter((g) => g.goal.trim())
      .map((g) => ({ sprint: g.sprintName, space: g.spaceName, status: g.status, goal: g.goal.replace(/\s*\n+\s*/g, " · ").trim().slice(0, GOAL_MAX) })),
  };
}
