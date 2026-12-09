// Bản tin quản lý cho bot (GET /api/agent/v1/brief — docs/agent-pipeline/README.md): luật "chậm / quá hạn / đứng im / chờ người /
// trống việc". THUẦN — có test. Ngày (today, startDate, endDate, deadline) là Date 00:00 UTC theo ngày VN (vnToday, cột @db.Date).

import { AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { isClosedStatus } from "@/lib/work-item-status";

/** Việc đang làm (IN PROGRESS) mà từng này ngày không ai cập nhật / bình luận / đụng việc con → "đứng im". */
export const STALE_DAYS = 3;
/** Việc chờ người trả lời (nhãn ai:* chờ người) từng này ngày trở lên → báo. */
export const WAITING_DAYS = 1;
/** Sprint "chậm" khi % việc xong thấp hơn % thời gian đã qua quá từng này điểm %. */
export const BEHIND_MARGIN_PCT = 15;

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

/** Bước dây chuyền đang chờ NGƯỜI (không tính bước chờ bot như ai:moi, ai:dev-cho-tra-loi). */
export const WAITING_ON_PEOPLE: readonly AiState[] = [
  AI_STATES.NEEDS_CLARIFICATION,
  AI_STATES.SPEC_REVIEW,
  AI_STATES.TESTING,
  AI_STATES.CODE_REVIEW,
  AI_STATES.NEEDS_HUMAN,
];

/** Số ngày lịch giữa 2 ngày (Date 00:00 UTC). */
export const daysBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / DAY_MS);
const daysSince = (at: Date, now: Date): number => Math.max(0, Math.floor((now.getTime() - at.getTime()) / DAY_MS));

export interface SprintCounts {
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  points: number;
  donePoints: number;
}

export function countSprintItems(items: readonly { status: string; points: number }[]): SprintCounts {
  return items.reduce<SprintCounts>(
    (acc, item) => ({
      total: acc.total + 1,
      done: acc.done + (item.status === "DONE" ? 1 : 0),
      inProgress: acc.inProgress + (item.status === "IN_PROGRESS" ? 1 : 0),
      todo: acc.todo + (item.status === "TODO" ? 1 : 0),
      points: acc.points + item.points,
      donePoints: acc.donePoints + (item.status === "DONE" ? item.points : 0),
    }),
    { total: 0, done: 0, inProgress: 0, todo: 0, points: 0, donePoints: 0 },
  );
}

/** on-track = kịp · behind = chậm · not-started = chưa qua ngày nào · ended = quá ngày kết thúc mà chưa đóng · no-dates = thiếu ngày. */
export type SprintPace = "on-track" | "behind" | "not-started" | "ended" | "no-dates";

export interface SprintPaceInfo {
  daysTotal: number | null;
  /** Số ngày đã TRỌN qua (bản tin chạy buổi sáng: hôm nay chưa tính). */
  daysElapsed: number | null;
  timePct: number | null;
  /** % việc xong theo số việc (điểm thường để 0 nên không dùng điểm). null = sprint chưa có việc. */
  donePct: number | null;
  pace: SprintPace;
}

export function sprintPace(sprint: { startDate: Date | null; endDate: Date | null }, counts: SprintCounts, today: Date): SprintPaceInfo {
  const donePct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : null;
  if (!sprint.startDate || !sprint.endDate) return { daysTotal: null, daysElapsed: null, timePct: null, donePct, pace: "no-dates" };
  const daysTotal = Math.max(1, daysBetween(sprint.startDate, sprint.endDate) + 1);
  const passed = daysBetween(sprint.startDate, today);
  if (passed >= daysTotal) return { daysTotal, daysElapsed: daysTotal, timePct: 100, donePct, pace: "ended" };
  const daysElapsed = Math.max(0, passed);
  const timePct = Math.round((daysElapsed / daysTotal) * 100);
  if (daysElapsed === 0) return { daysTotal, daysElapsed, timePct, donePct, pace: "not-started" };
  const pace = donePct !== null && donePct + BEHIND_MARGIN_PCT < timePct ? "behind" : "on-track";
  return { daysTotal, daysElapsed, timePct, donePct, pace };
}

export const isOverdueItem = (item: { status: string; deadline: Date | null }, today: Date): boolean =>
  !isClosedStatus(item.status) && item.deadline !== null && item.deadline.getTime() < today.getTime();

/** Lần cuối có người đụng vào việc: sửa việc, bình luận, sửa việc con (mỗi mảng chỉ cần phần tử mới nhất). */
export function lastActivity(row: { updatedAt: Date; comments: readonly { createdAt: Date }[]; subtasks: readonly { updatedAt: Date }[] }): Date {
  const times = [row.updatedAt.getTime(), ...row.comments.map((c) => c.createdAt.getTime()), ...row.subtasks.map((s) => s.updatedAt.getTime())];
  return new Date(Math.max(...times));
}

export type OpenItemFlag = { kind: "waiting" | "stale"; days: number };

/** Việc chưa xong: chờ người (nhãn ai:* chờ người, ≥ WAITING_DAYS) hay đứng im (IN PROGRESS, ≥ STALE_DAYS) — không thì null. */
export function classifyOpenItem(item: { status: string; aiState: AiState | null; lastActivityAt: Date }, now: Date): OpenItemFlag | null {
  if (isClosedStatus(item.status)) return null;
  const days = daysSince(item.lastActivityAt, now);
  if (item.aiState && WAITING_ON_PEOPLE.includes(item.aiState)) return days >= WAITING_DAYS ? { kind: "waiting", days } : null;
  if (item.status === "IN_PROGRESS" && days >= STALE_DAYS) return { kind: "stale", days };
  return null;
}

/** Mốc "việc xong gần đây": 00:00 giờ VN của ngày làm việc trước (thứ 2 → thứ 6 tuần trước; chủ nhật → thứ 6). */
export function doneWindowStart(today: Date): Date {
  const weekday = today.getUTCDay();
  const back = weekday === 1 ? 3 : weekday === 0 ? 2 : 1;
  return new Date(today.getTime() - back * DAY_MS - VN_OFFSET_MS);
}

export interface Person {
  name: string;
  username: string;
}

export interface PersonLoad extends Person {
  /** Việc chưa xong trong sprint tuần này. */
  open: number;
  inProgress: number;
  todo: number;
  points: number;
  /** Việc quá hạn của người đó (mọi việc, kể cả ngoài sprint). */
  overdue: number;
}

/**
 * Tải việc theo người: `openItems` = việc chưa xong trong sprint tuần này; `overdueByUsername` = số việc quá hạn mỗi người (mọi việc).
 * `idle` = thành viên không có việc chưa xong trong sprint và không có việc quá hạn.
 */
export function summarizeWorkload(
  openItems: readonly { status: string; points: number; assignee: Person | null }[],
  members: readonly Person[],
  overdueByUsername: ReadonlyMap<string, number>,
): { people: PersonLoad[]; idle: Person[]; unassigned: number } {
  const names = new Map(members.map((m) => [m.username, m.name]));
  const loads = new Map<string, PersonLoad>();
  const loadOf = (p: Person): PersonLoad => {
    const existing = loads.get(p.username);
    if (existing) return existing;
    const fresh: PersonLoad = { name: p.name, username: p.username, open: 0, inProgress: 0, todo: 0, points: 0, overdue: 0 };
    loads.set(p.username, fresh);
    return fresh;
  };
  for (const item of openItems) {
    if (!item.assignee) continue;
    const prev = loadOf(item.assignee);
    loads.set(prev.username, {
      ...prev,
      open: prev.open + 1,
      inProgress: prev.inProgress + (item.status === "IN_PROGRESS" ? 1 : 0),
      todo: prev.todo + (item.status === "TODO" ? 1 : 0),
      points: prev.points + item.points,
    });
  }
  for (const [username, count] of overdueByUsername) {
    const prev = loadOf({ username, name: names.get(username) ?? username });
    loads.set(username, { ...prev, overdue: count });
  }
  const people = [...loads.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue || a.name.localeCompare(b.name, "vi"));
  const idle = members.filter((m) => !loads.has(m.username));
  return { people, idle, unassigned: openItems.filter((i) => !i.assignee).length };
}
