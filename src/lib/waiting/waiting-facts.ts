// Đọc sự kiện "ai phải xử lý" từ dòng DB của việc / subtask — DÙNG CHUNG cho thông báo (needs-human-notify.ts, waiting-notify.ts) và
// danh sách "Chờ tôi" (waiting-load.ts), để cùng 1 việc luôn ra cùng 1 người. THUẦN (chỉ import kiểu Prisma) — có test.

import type { Prisma } from "@prisma/client";
import type { NeedsHumanFacts } from "@/lib/agent/needs-human-model";
import type { AiState } from "@/lib/agent/pipeline";
import { effectiveManager } from "@/lib/work-item-manager-model";
import { isHeldByPlan, toPlanItemState } from "@/lib/projects/plan-item";
import type { CodeReviewFacts, WaitingPerson } from "@/lib/waiting/waiting-model";

export const PERSON_SELECT = { select: { id: true, role: true, agentTokens: { select: { id: true }, take: 1 } } } as const;

interface PersonRow {
  id: string;
  role: string;
  agentTokens: readonly unknown[];
}

/** Bot = user có token agent (kể cả đã thu hồi) — như mọi chỗ khác của dây chuyền. */
export function personFact(p: PersonRow | null | undefined): WaitingPerson | null {
  return p ? { id: p.id, isAgent: p.agentTokens.length > 0, isAdmin: p.role === "ADMIN" } : null;
}

const PROJECT_SELECT = { select: { project: { select: { owner: PERSON_SELECT } } } } as const;

/** Trường của work item (việc, hoặc việc cha của subtask) cho cả 2 luật. */
export const ITEM_FACTS_SELECT = {
  reporter: PERSON_SELECT,
  assignee: PERSON_SELECT,
  manager: PERSON_SELECT,
  // Luật giữ việc (plan_state của việc + Epic cha) — subtask dùng của việc cha.
  planState: true,
  projectGroup: PROJECT_SELECT,
  parent: { select: { projectGroup: PROJECT_SELECT, planState: true } },
} satisfies Prisma.WorkItemSelect;

export const SUB_FACTS_SELECT = { reporter: PERSON_SELECT, assignee: PERSON_SELECT, manager: PERSON_SELECT } satisfies Prisma.SubtaskSelect;

type ProjectRow = { project: { owner: PersonRow | null } } | null;

export interface ItemFactsRow {
  reporter: PersonRow | null;
  assignee: PersonRow | null;
  manager: PersonRow | null;
  planState: string | null;
  projectGroup: ProjectRow;
  parent: { projectGroup: ProjectRow; planState: string | null } | null;
}

export interface SubFactsRow {
  reporter: PersonRow | null;
  assignee: PersonRow | null;
  manager: PersonRow | null;
}

/**
 * "Cần người": work item → dự án của Epic cha; subtask → dự án chứa việc cha (cha là Epic gắn dự án, hoặc Epic cha của cha). Người tạo
 * của subtask = người thật (khác người đổi) đầu tiên trong [người tạo subtask, người tạo việc cha]. Người phụ trách: của subtask, trống
 * thì của việc cha.
 */
export function needsHumanFactsOf(item: ItemFactsRow, sub: SubFactsRow | null, actorId: string | null, from: AiState | null): NeedsHumanFacts {
  const project = (sub ? (item.projectGroup ?? item.parent?.projectGroup) : item.parent?.projectGroup)?.project ?? null;
  const isHumanOther = (p: WaitingPerson | null) => p !== null && !p.isAgent && p.id !== actorId;
  const reporter = sub ? ([personFact(sub.reporter), personFact(item.reporter)].find(isHumanOther) ?? null) : personFact(item.reporter);
  return {
    manager: personFact(effectiveManager(sub?.manager, item.manager)),
    project: project && {
      owner: personFact(project.owner),
      planHeld: isHeldByPlan({ planState: toPlanItemState(item.planState), parentPlanState: toPlanItemState(item.parent?.planState) }),
    },
    reporter,
    assignee: personFact(sub ? sub.assignee : item.assignee),
    actorId,
    from,
  };
}

/**
 * "Chờ duyệt code": như luật server (lib/agent/code-review.ts approvalFacts) — PIC dự án của Epic cha của work item (subtask: của việc
 * cha), người tạo work item (subtask: của việc cha), người phụ trách của subtask + việc cha. Người được giao: của subtask nếu là subtask.
 */
export function codeReviewFactsOf(item: ItemFactsRow, sub: SubFactsRow | null, actorId: string | null): CodeReviewFacts {
  return {
    managers: sub ? [personFact(sub.manager), personFact(item.manager)] : [personFact(item.manager)],
    projectOwner: personFact(item.parent?.projectGroup?.project.owner),
    reporter: personFact(item.reporter),
    assignee: personFact(sub ? sub.assignee : item.assignee),
    actorId,
  };
}
