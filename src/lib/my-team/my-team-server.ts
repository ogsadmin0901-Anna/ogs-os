import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import {
  MY_TEAM_CLOSED_STATUSES,
  buildMyTeamMembers,
  countDoneByAssignee,
  isTeamMemberVisible,
  myTeamOverdueBefore,
  myTeamWeekStart,
  type MyTeamResponse,
} from "@/lib/my-team/my-team-model";

// Đọc Team của tôi (OGS-224) — luật ở my-team-model.ts. Nơi gọi PHẢI kiểm quyền trước (canOpenMyTeam — API GET /api/team).
// Việc được đếm giống "Việc của tôi": việc thật (không phải đề xuất chưa duyệt), đã vào làm (không còn ở Discovery), không phải Epic /
// Deal. Chỉ trả số đếm, không trả việc.

const DEAL_TYPE_NAME = "Deal";

function countedWork(): Prisma.WorkItemWhereInput[] {
  return [
    visibleWorkWhere(),
    IN_DELIVERY,
    { OR: [{ typeId: null }, { workItemType: { name: { notIn: [EPIC_TYPE_NAME, DEAL_TYPE_NAME] } } }] },
  ];
}

const toMap = (rows: { assigneeId: string | null; _count: { _all: number } }[]) =>
  new Map(rows.flatMap((r) => (r.assigneeId ? [[r.assigneeId, r._count._all] as const] : [])));

export async function loadMyTeam(managerUserId: string, now: Date = new Date()): Promise<MyTeamResponse> {
  const me = await db.employee.findUnique({ where: { userId: managerUserId }, select: { id: true } });
  if (!me) return { members: [] };
  const rows = await db.employee.findMany({
    where: { managerId: me.id, NOT: { userId: managerUserId } },
    select: { status: true, user: { select: { id: true, name: true, avatarUrl: true, accountStatus: true } } },
  });
  const ids = rows.filter(isTeamMemberVisible).map((r) => r.user.id);
  if (ids.length === 0) return { members: [] };

  const open = { assigneeId: { in: ids }, status: { notIn: [...MY_TEAM_CLOSED_STATUSES] }, AND: countedWork() } satisfies Prisma.WorkItemWhereInput;
  const [active, overdue, done] = await Promise.all([
    db.workItem.groupBy({ by: ["assigneeId"], where: open, _count: { _all: true } }),
    db.workItem.groupBy({ by: ["assigneeId"], where: { ...open, deadline: { lt: myTeamOverdueBefore(now) } }, _count: { _all: true } }),
    db.taskActivity.findMany({
      where: {
        field: "status",
        newValue: "DONE",
        createdAt: { gte: myTeamWeekStart(now) },
        workItem: { assigneeId: { in: ids }, status: "DONE", AND: countedWork() },
      },
      select: { workItemId: true, workItem: { select: { assigneeId: true } } },
    }),
  ]);

  return {
    members: buildMyTeamMembers(rows, {
      active: toMap(active),
      overdue: toMap(overdue),
      doneThisWeek: countDoneByAssignee(done.map((d) => ({ workItemId: d.workItemId, assigneeId: d.workItem.assigneeId }))),
    }),
  };
}
