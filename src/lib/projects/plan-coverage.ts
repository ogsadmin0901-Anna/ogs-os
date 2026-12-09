// Plan của dự án có phủ đủ chỉ tiêu không: mỗi chỉ tiêu có những Epic nào phục vụ (space_project_epic_target), chỉ tiêu nào
// chưa có Epic — để admin thấy ngay trước khi bấm Duyệt plan (trang dự án: khối Plan + khối Mục tiêu). THUẦN — có test
// (src/lib/projects/plan-coverage.test.ts).

import type { PlanStatus } from "@/lib/projects/plan";
import { isClosedStatus } from "@/lib/work-item-status";

/** Phần cần của 1 nhóm việc (Epic) — khớp ProjectEpicGroup. */
export interface CoverageGroup {
  id: string;
  targetIds: readonly string[];
}

export interface TargetCoverage<T, G> {
  target: T;
  /** Epic phục vụ chỉ tiêu này, theo thứ tự nhóm của dự án. */
  epics: G[];
}

export interface PlanCoverage<T, G> {
  /** Theo thứ tự chỉ tiêu. */
  items: TargetCoverage<T, G>[];
  /** Số chỉ tiêu đã có ít nhất 1 Epic. */
  covered: number;
  total: number;
  /** Chỉ tiêu chưa có Epic nào. */
  uncovered: T[];
}

/** Ghép chỉ tiêu ↔ Epic. Id chỉ tiêu lạ trong targetIds (chỉ tiêu đã xoá) bị bỏ qua; 1 epic ghi trùng chỉ tiêu chỉ tính 1 lần. */
export function planCoverage<T extends { id: string }, G extends CoverageGroup>(
  targets: readonly T[],
  groups: readonly G[],
): PlanCoverage<T, G> {
  const items = targets.map((target) => ({ target, epics: groups.filter((g) => g.targetIds.includes(target.id)) }));
  const uncovered = items.filter((i) => i.epics.length === 0).map((i) => i.target);
  return { items, covered: items.length - uncovered.length, total: items.length, uncovered };
}

/**
 * Hiện phần "Epic phục vụ" dưới từng chỉ tiêu: dự án có plan (Agent PO lên), hoặc đã có epic gắn chỉ tiêu. Dự án người tự quản lý,
 * chưa gắn gì → giữ giao diện như cũ.
 */
export function showsCoverage(planStatus: PlanStatus | null, groups: readonly CoverageGroup[]): boolean {
  return planStatus !== null || groups.some((g) => g.targetIds.length > 0);
}

/** Phần cần của 1 việc trong plan để biết duyệt plan có chuyển nó cho Agent Dev không. */
export interface PlanTaskLike {
  status: string;
  /** isAgent = người được giao là bot (user có agent_token — như `agentTokens: { some: {} }` ở server). */
  assignee: { isAgent?: boolean } | null;
  /** Đang "Cần người" (ai:can-nguoi) — Duyệt plan không chuyển cho Agent Dev, người xử lý. */
  needsHuman?: boolean;
}

/**
 * Việc chưa xong của plan có được Duyệt plan chuyển cho Agent Dev không: chỉ việc GIAO CHO BOT. Việc giao người / chưa giao → để nguyên
 * cho người làm (space chưa gắn repo code — EXC, CRM… — PO lên plan để trống người làm, không để Agent Dev nhận nhầm). Khớp
 * markSpecReady (src/actions/project-plan.ts — PLAN_BOT_ASSIGNED_WHERE).
 */
export function movesToAgentDev(task: PlanTaskLike): boolean {
  // "Cần người" có nhãn ai:* → markSpecReady bỏ qua dù giao bot.
  return !isClosedStatus(task.status) && task.assignee?.isAgent === true && task.needsHuman !== true;
}

/**
 * Điều kiện Prisma "việc giao cho bot" của markSpecReady — cùng phép thử với movesToAgentDev (người được giao có agent_token). Để ở đây
 * (thuần, không import Prisma) để test chung với phần đếm của hộp xác nhận.
 */
export const PLAN_BOT_ASSIGNED_WHERE = { assignee: { is: { agentTokens: { some: {} } } } } as const;

/**
 * Việc chưa xong của plan: `agent` = sẽ chuyển cho Agent Dev khi duyệt, `human` = đang "Cần người" (không chuyển), `people` = giao
 * người / chưa giao — giữ nguyên.
 */
export function openTaskCounts(groups: readonly { tasks: readonly PlanTaskLike[] }[]): { agent: number; people: number; human: number } {
  const open = groups.flatMap((g) => g.tasks).filter((t) => !isClosedStatus(t.status));
  const agent = open.filter(movesToAgentDev).length;
  const human = open.filter((t) => t.needsHuman === true).length;
  return { agent, people: open.length - agent - human, human };
}

/** Số việc sẽ chuyển cho Agent Dev khi duyệt: chưa xong + giao bot (việc đã có nhãn ai:* không đếm riêng được ở đây). */
export function openTaskCount(groups: readonly { tasks: readonly PlanTaskLike[] }[]): number {
  return openTaskCounts(groups).agent;
}
