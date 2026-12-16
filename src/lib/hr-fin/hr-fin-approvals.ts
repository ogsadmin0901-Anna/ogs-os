import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { isSystemAdmin } from "@/lib/permissions";
import { isHrFinSpace, spaceOwnersAndMembers } from "@/lib/hr-fin/hr-fin-server";
import { canApproveHrFin, HR_FIN_MSG } from "@/lib/hr-fin/hr-fin-model";

// Tab Phê duyệt của space HR & FIN (OGS-148) — server-only, KHÔNG "use server" (nhận session đã xác thực từ trang).

export interface HrFinApprovalRow {
  id: string;
  title: string;
  taskCode: string | null;
  taskNumber: number | null;
  assignee: { id: string; name: string } | null;
  reviewer: { id: string; name: string } | null;
  /** Người duyệt trống / đã rời space → chủ space duyệt. */
  approverIsOwner: boolean;
  deadline: string | null;
  canApprove: boolean;
}

/** Việc Chờ duyệt của space HR & FIN + người xem có bấm Duyệt được không (cùng luật với hàm đổi trạng thái lõi). */
export async function loadHrFinApprovals(session: AuthzSession, spaceId: string): Promise<HrFinApprovalRow[]> {
  const id = await assertSpaceAccess(session, spaceId, "read");
  if (!(await isHrFinSpace(id))) throw new ActionError(HR_FIN_MSG.notHrFinSpace);
  const [rows, { memberIds, ownerIds }] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [readableWorkItemWhere(session), { spaceId: id, status: "IN_REVIEW" }] },
      select: {
        id: true,
        title: true,
        taskCode: true,
        taskNumber: true,
        deadline: true,
        assignee: { select: { id: true, name: true } },
        reviewer: { select: { id: true, name: true } },
      },
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { updatedAt: "asc" }],
      take: 500,
    }),
    spaceOwnersAndMembers(id),
  ]);
  const admin = isSystemAdmin(session);
  return rows.map((r) => {
    const reviewerIsMember = !!r.reviewer && memberIds.has(r.reviewer.id);
    return {
      id: r.id,
      title: r.title,
      taskCode: r.taskCode,
      taskNumber: r.taskNumber,
      assignee: r.assignee,
      reviewer: r.reviewer,
      approverIsOwner: !reviewerIsMember,
      deadline: r.deadline ? r.deadline.toISOString().slice(0, 10) : null,
      canApprove: canApproveHrFin({
        actorId: session.user.id,
        actorIsAdmin: admin,
        assigneeId: r.assignee?.id ?? null,
        reviewerId: r.reviewer?.id ?? null,
        reviewerIsMember,
        ownerIds,
      }),
    };
  });
}
