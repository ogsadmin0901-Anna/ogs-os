import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { isHrFinSpace } from "@/lib/hr-fin/hr-fin-server";
import { HR_FIN_MSG } from "@/lib/hr-fin/hr-fin-model";
import { approvalActorOf } from "@/lib/task-approval-server";
import { APPROVAL_LEVEL_CEO, canDecideApproval } from "@/lib/task-approval-model";

// Tab Phê duyệt của space HR & FIN (OGS-148) — server-only, KHÔNG "use server" (nhận session đã xác thực từ trang).
// OGS-172: việc HR & FIN trình thẳng CEO (bỏ cấp Manager) → nút Duyệt / Trả lại chỉ hiện với CEO / Quản trị (không phải người làm, không
// phải bot) — cùng luật duyệt 2 cấp với chi tiết việc (lib/task-approval-model.ts).

export interface HrFinApprovalRow {
  id: string;
  title: string;
  taskCode: string | null;
  taskNumber: number | null;
  assignee: { id: string; name: string } | null;
  reviewer: { id: string; name: string } | null;
  deadline: string | null;
  canApprove: boolean;
}

/** Việc Chờ duyệt của space HR & FIN + người xem có bấm Duyệt được không (cùng luật với hàm đổi trạng thái lõi). */
export async function loadHrFinApprovals(session: AuthzSession, spaceId: string): Promise<HrFinApprovalRow[]> {
  const id = await assertSpaceAccess(session, spaceId, "read");
  if (!(await isHrFinSpace(id))) throw new ActionError(HR_FIN_MSG.notHrFinSpace);
  const [rows, actor] = await Promise.all([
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
    approvalActorOf(session),
  ]);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    taskCode: r.taskCode,
    taskNumber: r.taskNumber,
    assignee: r.assignee,
    reviewer: r.reviewer,
    deadline: r.deadline ? r.deadline.toISOString().slice(0, 10) : null,
    canApprove: canDecideApproval(APPROVAL_LEVEL_CEO, { actor, assigneeId: r.assignee?.id ?? null, reviewerId: r.reviewer?.id ?? null }),
  }));
}
