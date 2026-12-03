import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { workItemDeniedReason, type AuthzSession } from "@/lib/authz";
import { Prisma } from "@prisma/client";
import { decidedByHuman } from "@/lib/agent/discovery-facts";
import { discoveryWaitReason, isAdopted, projectChangeBlocker } from "@/lib/discovery-queue";
import { canBeProposed } from "@/lib/intake";
import { isAgentCaller } from "@/lib/projects/plan-review";
import { discoveryPriority, type DiscoveryScore } from "@/lib/discovery-score";
import type { DiscoveryProjectInfo } from "@/lib/intake";
import { canViewProjectId, readableProjectWhere } from "@/lib/projects/project-access";
import { PROJECT_PRIVATE_MESSAGE } from "@/lib/projects/project-visibility";

// Dự án + điểm PO của 1 mục Discovery cho panel (getIntakeDecisionInfo) và luật đổi ô Dự án (setDiscoveryProject). Server-only, KHÔNG
// "use server". Luật thuần: @/lib/discovery-queue, @/lib/discovery-score.

const PROJECTS_MAX = 100;

/** Ownership của item cho workItemDeniedReason (đã qua loadVisibleWorkItem). */
interface VisibleItem {
  id: string;
  spaceId: string | null;
  reporterId: string | null;
  assigneeId: string | null;
  ownerId: string | null;
}

function scoreOf(row: {
  discoveryImpact: number | null;
  discoveryReach: number | null;
  discoveryEffort: number | null;
  discoveryReasons: unknown;
}): DiscoveryScore | null {
  if (row.discoveryImpact === null || row.discoveryReach === null || row.discoveryEffort === null) return null;
  const why = (row.discoveryReasons ?? {}) as Record<string, unknown>;
  const reason = (key: string) => (typeof why[key] === "string" ? (why[key] as string) : "");
  return {
    impact: row.discoveryImpact,
    reach: row.discoveryReach,
    effort: row.discoveryEffort,
    reasons: { impact: reason("impact"), reach: reason("reach"), effort: reason("effort") },
  };
}

/** Dự án của space người xem thấy được cho ô chọn (mới nhất trước) — dự án Riêng tư không có tên thì không hiện (EXC-1788). */
export async function spaceProjectOptions(session: AuthzSession, spaceId: string): Promise<{ id: string; name: string }[]> {
  return db.spaceProject.findMany({
    where: { AND: [await readableProjectWhere(session), { spaceId }] },
    select: { id: true, name: true },
    orderBy: { createdAt: "desc" },
    take: PROJECTS_MAX,
  });
}

/** Dự án + điểm PO + đang chờ gì của mục (null khi mục không dùng Discovery / không thuộc space). */
export async function loadDiscoveryInfo(session: AuthzSession, item: VisibleItem, eligible: boolean): Promise<DiscoveryProjectInfo | null> {
  if (!eligible || !item.spaceId) return null;
  const [row, projects, denied, decideDenied] = await Promise.all([
    db.workItem.findUniqueOrThrow({
      where: { id: item.id },
      select: {
        intake: true,
        intakeDecidedAt: true,
        intakeDecidedBy: { select: { agentTokens: { select: { id: true }, take: 1 } } },
        discoveryProjectId: true,
        discoveryProject: { select: { id: true, name: true, plannerId: true, planStatus: true } },
        discoveryImpact: true,
        discoveryReach: true,
        discoveryEffort: true,
        discoveryReasons: true,
        discoveryScoredAt: true,
        discoveryScoredBy: { select: { name: true } },
        parent: { select: { projectGroup: { select: { projectId: true } } } },
      },
    }),
    spaceProjectOptions(session, item.spaceId),
    workItemDeniedReason(session, item, "edit"),
    workItemDeniedReason(session, item, "issue.decide"),
  ]);
  const score = scoreOf(row);
  // Ô "Dự án" trên việc: dự án Riêng tư người xem không có quyền → không hiện tên, cũng không đổi được (EXC-1788 mục 9).
  const hidden = row.discoveryProject !== null && !(await canViewProjectId(session, row.discoveryProject.id));
  const project = hidden ? null : row.discoveryProject;
  const adopted = isAdopted({ discoveryProjectId: row.discoveryProjectId, parentProjectId: row.parent?.projectGroup?.projectId ?? null });
  return {
    project: project ? { id: project.id, name: project.name } : null,
    projects,
    score,
    priority: discoveryPriority(score),
    scoredAt: row.discoveryScoredAt,
    scoredBy: row.discoveryScoredBy?.name ?? null,
    waitReason: adopted
      ? null
      : discoveryWaitReason(row, project ? { plannerId: project.plannerId } : null),
    // Cùng luật với changeDiscoveryProject (projectChangeBlocker; người gọi là người — trang web). Mục còn ở Discovery cần quyền sửa mục.
    canSetProject:
      !hidden &&
      denied === null &&
      projectChangeBlocker({
        proposable: true,
        intake: row.intake,
        decidedByHuman: decidedByHuman(row),
        adopted,
        isBot: false,
        canDecide: decideDenied === null,
        projectId: project?.id ?? "chosen",
      }) === null,
  };
}

/**
 * Đổi ô Dự án (setDiscoveryProject — đã kiểm quyền SỬA mục): luật projectChangeBlocker — chỉ Story / Task của space Scrum; mục còn ở
 * Discovery → ai sửa được mục; mục đã "Làm ngay" → chỉ NGƯỜI có quyền quyết Discovery, mục phải được người quyết qua Discovery (việc Backlog
 * thường gắn dự án = lối tắt vào hàng nhận của PO → Spec sẵn sàng không qua duyệt spec), không bỏ trống, chưa nằm trong Epic dự án; dự
 * án cùng space. Đổi dự án → xoá điểm PO (điểm chấm theo chỉ tiêu dự án cũ; PO chấm lại). History ghi TÊN dự án ("discoveryProject").
 */
export async function changeDiscoveryProject(
  session: AuthzSession,
  item: VisibleItem & { spaceId: string },
  projectId: string | null,
): Promise<boolean> {
  const [row, isBot, decideDenied] = await Promise.all([
    db.workItem.findUniqueOrThrow({
      where: { id: item.id },
      select: {
        intake: true,
        intakeDecidedAt: true,
        intakeDecidedBy: { select: { agentTokens: { select: { id: true }, take: 1 } } },
        discoveryProjectId: true,
        discoveryProject: { select: { name: true } },
        workItemType: { select: { name: true } },
        space: { select: { type: true } },
        parent: { select: { projectGroup: { select: { projectId: true } } } },
      },
    }),
    isAgentCaller(session),
    workItemDeniedReason(session, item, "issue.decide"),
  ]);
  const blocker = projectChangeBlocker({
    proposable: canBeProposed(row.workItemType?.name, row.space?.type),
    intake: row.intake,
    decidedByHuman: decidedByHuman(row),
    adopted: isAdopted({ discoveryProjectId: row.discoveryProjectId, parentProjectId: row.parent?.projectGroup?.projectId ?? null }),
    isBot,
    canDecide: decideDenied === null,
    projectId,
  });
  if (blocker) throw new ActionError(blocker);
  const next = projectId ? await db.spaceProject.findFirst({ where: { id: projectId, spaceId: item.spaceId }, select: { name: true } }) : null;
  if (projectId && !next) throw new ActionError("Dự án không thuộc space này");
  // Gắn / gỡ dự án Riêng tư cần xem được dự án đó (EXC-1788) — cả dự án mới lẫn dự án đang gắn.
  if (projectId && !(await canViewProjectId(session, projectId))) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
  if (row.discoveryProjectId && row.discoveryProjectId !== projectId && !(await canViewProjectId(session, row.discoveryProjectId))) {
    throw new ActionError(PROJECT_PRIVATE_MESSAGE);
  }
  if (row.discoveryProjectId === projectId) return false;
  await db.$transaction([
    db.workItem.update({
      where: { id: item.id },
      data: {
        discoveryProjectId: projectId,
        discoveryImpact: null,
        discoveryReach: null,
        discoveryEffort: null,
        discoveryReasons: Prisma.DbNull,
        discoveryScoredAt: null,
        discoveryScoredById: null,
      },
      select: { id: true },
    }),
    db.taskActivity.create({
      data: {
        workItemId: item.id,
        userId: session.user.id,
        field: "discoveryProject",
        oldValue: row.discoveryProject?.name ?? null,
        newValue: next?.name ?? null,
      },
    }),
  ]);
  return true;
}
