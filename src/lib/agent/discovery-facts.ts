import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import type { AdoptFacts, AdoptTransitionFacts, PlanBot } from "@/lib/discovery-queue";
import { toPlanStatus, type PlanStatus } from "@/lib/projects/plan";

// Sự kiện DB cho luật Discovery (lib/discovery-queue.ts — thuần, có test). Tách khỏi lib/agent/discovery.ts để lib/agent/tasks.ts dùng
// được (transitionTask) mà không vòng import.

type Db = Prisma.TransactionClient | typeof db;

/** Mục được NGƯỜI quyết "Làm ngay" / … qua Discovery (có dấu quyết định, người quyết không có token agent). */
export const DECIDED_BY_HUMAN_WHERE = {
  intakeDecidedAt: { not: null },
  intakeDecidedBy: { agentTokens: { none: {} } },
} satisfies Prisma.WorkItemWhereInput;

const DECIDER_SELECT = { intakeDecidedAt: true, intakeDecidedBy: { select: { agentTokens: { select: { id: true }, take: 1 } } } } as const;

/** decidedByHuman từ các cột đã chọn bằng DECIDER_SELECT. */
export function decidedByHuman(row: { intakeDecidedAt: Date | null; intakeDecidedBy: { agentTokens: { id: string }[] } | null }): boolean {
  return row.intakeDecidedAt !== null && row.intakeDecidedBy !== null && row.intakeDecidedBy.agentTokens.length === 0;
}

/** Bot `canPlan` còn hạn (token chưa thu hồi / chưa hết hạn), tài khoản chưa khoá — Agent PO. */
export function canPlanBotWhere(now: Date): Prisma.UserWhereInput {
  return { locked: false, agentTokens: { some: { canPlan: true, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } };
}

/** Bot canPlan là thành viên của từng space (để chọn bot chấm mục chưa có Agent lên plan — discoveryOwnerBot). */
export async function canPlanBotsBySpace(spaceIds: readonly string[]): Promise<Map<string, PlanBot[]>> {
  const out = new Map<string, PlanBot[]>();
  if (spaceIds.length === 0) return out;
  const rows = await db.spaceMember.findMany({
    where: { spaceId: { in: [...spaceIds] }, user: canPlanBotWhere(new Date()) },
    select: { spaceId: true, user: { select: { id: true, username: true } } },
  });
  for (const row of rows) out.set(row.spaceId, [...(out.get(row.spaceId) ?? []), row.user]);
  return out;
}

/** Dự án gắn với mục Discovery (đủ cho checkAdoptScope / discoveryWaitReason) + khung thời gian. */
export interface DiscoveryProjectRef {
  id: string;
  name: string;
  spaceId: string;
  plannerId: string | null;
  planStatus: PlanStatus | null;
  endDate: Date | null;
}

export interface AdoptItem extends AdoptFacts {
  id: string;
  spaceId: string | null;
  project: DiscoveryProjectRef | null;
}

const PROJECT_REF_SELECT = { id: true, name: true, spaceId: true, plannerId: true, planStatus: true, endDate: true } as const;

/** Mục Discovery + dự án đã gắn + Epic cha hiện tại — cho đường nhận `adoptFor` (task-write). */
export async function loadAdoptItem(workItemId: string): Promise<AdoptItem | null> {
  const row = await db.workItem.findUnique({
    where: { id: workItemId },
    select: {
      id: true,
      spaceId: true,
      intake: true,
      status: true,
      ...DECIDER_SELECT,
      discoveryProjectId: true,
      discoveryProject: { select: PROJECT_REF_SELECT },
      parent: { select: { projectGroup: { select: { projectId: true } } } },
      labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { id: true }, take: 1 },
    },
  });
  if (!row) return null;
  const project = row.discoveryProject ? { ...row.discoveryProject, planStatus: toPlanStatus(row.discoveryProject.planStatus) } : null;
  return {
    id: row.id,
    spaceId: row.spaceId,
    intake: row.intake,
    discoveryProjectId: row.discoveryProjectId,
    parentProjectId: row.parent?.projectGroup?.projectId ?? null,
    decidedByHuman: decidedByHuman(row),
    hasAiLabel: row.labels.length > 0,
    started: row.status !== "TODO",
    project,
  };
}

/** Sự kiện cho cạnh null → ai:spec-san-sang khi PO vừa nhận mục (đọc trong transaction đã khoá dòng của transitionTask). */
export async function adoptTransitionFacts(
  client: Db,
  workItemId: string,
): Promise<Omit<AdoptTransitionFacts, "canPlan" | "botId"> | null> {
  const row = await client.workItem.findUnique({
    where: { id: workItemId },
    select: {
      intake: true,
      ...DECIDER_SELECT,
      discoveryProjectId: true,
      parent: { select: { projectGroup: { select: { project: { select: { id: true, plannerId: true } } } } } },
    },
  });
  if (!row) return null;
  const project = row.parent?.projectGroup?.project ?? null;
  return {
    intake: row.intake,
    discoveryProjectId: row.discoveryProjectId,
    decidedByHuman: decidedByHuman(row),
    parentProjectId: project?.id ?? null,
    plannerId: project?.plannerId ?? null,
  };
}
