import "server-only";
import { Prisma } from "@prisma/client";
import { AI_LABEL_PREFIX, AI_STATES } from "@/lib/agent/pipeline";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { leaveProjectEffect, planStateActivity, toPlanItemState } from "@/lib/projects/plan-item";

// Việc rời dự án — MỘT chỗ ghi cho mọi đường: bỏ Epic khỏi dự án (unlinkProjectEpic), chuyển việc sang Epic ngoài dự án (updateWorkItem),
// xoá dự án (deleteProject), xoá Epic cha (deleteWorkItemWithRelations). Luật thuần: leaveProjectEffect (lib/projects/plan-item.ts) —
// việc PO đề xuất thôi là đề xuất của dự án (plan_state → null); việc đang bị plan giữ mà chưa ai làm, đang giao bot → bỏ trống người làm
// để không bot nào tự chạy việc chưa duyệt. Chạy TRONG transaction của người gọi, TRƯỚC khi gỡ liên kết (còn đọc được Epic cha), có lịch sử.

const ASSIGNEE_FIELD = "assigneeId";

const LEAVE_SELECT = {
  id: true,
  planState: true,
  status: true,
  assigneeId: true,
  assignee: { select: { agentTokens: { select: { id: true }, take: 1 } } },
  workItemType: { select: { name: true } },
  labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
  parent: { select: { planState: true } },
} satisfies Prisma.WorkItemSelect;

export interface ReleasedFromProject {
  /** Số việc thôi là đề xuất của dự án (plan_state → null). */
  released: number;
  /** Số việc bị bỏ trống người làm (đang giao bot, chưa ai làm). */
  unassigned: number;
}

/**
 * Áp luật rời dự án cho các việc khớp `scope` còn plan_state (việc người tạo không đụng). Khoá dòng trước khi đọc: bot nhận việc cùng
 * lúc (transitionTask cũng khoá dòng) thì bên sau thấy trạng thái mới. `keepAssignee` = người gọi vừa tự chọn người làm mới trong cùng
 * thao tác → không bỏ trống.
 */
export async function releaseFromProject(
  tx: Prisma.TransactionClient,
  scope: Prisma.WorkItemWhereInput,
  actorId: string,
  opts: { keepAssignee?: boolean } = {},
): Promise<ReleasedFromProject> {
  const where: Prisma.WorkItemWhereInput = { AND: [scope, { planState: { not: null } }] };
  const ids = (await tx.workItem.findMany({ where, select: { id: true } })).map((r) => r.id);
  if (ids.length === 0) return { released: 0, unassigned: 0 };
  await tx.$queryRaw`SELECT id FROM work_item WHERE id IN (${Prisma.join(ids)}) FOR UPDATE`;
  const rows = await tx.workItem.findMany({ where: { id: { in: ids }, planState: { not: null } }, select: LEAVE_SELECT });
  const effects = rows.map((r) => ({
    row: r,
    effect: leaveProjectEffect({
      state: toPlanItemState(r.planState),
      parentState: toPlanItemState(r.parent?.planState),
      isEpic: r.workItemType?.name === EPIC_TYPE_NAME,
      startedByAgent: r.labels.some((l) => l.name !== AI_STATES.NEEDS_HUMAN),
      status: r.status,
      assigneeIsBot: (r.assignee?.agentTokens.length ?? 0) > 0,
    }),
  }));
  const released = effects.filter((e) => e.effect.release).map((e) => e.row);
  const unassigned = opts.keepAssignee ? [] : effects.filter((e) => e.effect.clearAssignee).map((e) => e.row);
  if (released.length === 0) return { released: 0, unassigned: 0 };
  await tx.workItem.updateMany({ where: { id: { in: released.map((r) => r.id) } }, data: { planState: null } });
  if (unassigned.length > 0) {
    await tx.workItem.updateMany({ where: { id: { in: unassigned.map((r) => r.id) } }, data: { assigneeId: null } });
  }
  await tx.taskActivity.createMany({
    data: [
      ...released.map((r) => planStateActivity(r.id, actorId, toPlanItemState(r.planState), null)),
      ...unassigned.map((r) => ({ workItemId: r.id, userId: actorId, field: ASSIGNEE_FIELD, oldValue: r.assigneeId, newValue: null })),
    ],
  });
  return { released: released.length, unassigned: unassigned.length };
}
