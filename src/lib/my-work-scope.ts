import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin, type AuthzSession } from "@/lib/authz";
import { loadMyWork } from "@/lib/my-work";
import { MY_WORK_SCOPE_DENIED, availableScopes, teamDepartmentIds, teamMemberUserIds } from "@/lib/my-work-scope-model";
import type { MyWorkData, MyWorkScope } from "@/lib/my-work-types";
import { loadWaitingTargets } from "@/lib/waiting/waiting-load";

// Phạm vi xem của tab My Tasks (OGS-56) — kiểm ở SERVER theo tài khoản đăng nhập (không có ô giả lập vai trò). Luật: my-work-scope-model.ts.
// Không thêm quyền mới: Team = Trưởng phòng trên Sơ đồ tổ chức (HrDepartment.headEmployeeId → Employee.userId), Toàn công ty =
// admin hệ thống (isSystemAdmin). Phạm vi không được phép → ActionError.

/** Tài khoản của thành viên team (gồm chính tôi) — rỗng = tôi không làm Trưởng phòng nào. */
async function loadTeamUserIds(userId: string): Promise<string[]> {
  const departments = await db.hrDepartment.findMany({ select: { id: true, parentId: true, head: { select: { userId: true } } } });
  const teamIds = teamDepartmentIds(
    departments.map((d) => ({ id: d.id, parentId: d.parentId, headUserId: d.head?.userId ?? null })),
    userId,
  );
  if (teamIds.size === 0) return [];
  const ids = [...teamIds];
  const employees = await db.employee.findMany({
    where: {
      status: { not: "RESIGNED" },
      userId: { not: null },
      OR: [{ departmentId: { in: ids } }, { secondaryDepartments: { some: { departmentId: { in: ids } } } }],
    },
    select: { userId: true, status: true, departmentId: true, secondaryDepartments: { select: { departmentId: true } } },
  });
  const members = teamMemberUserIds(
    teamIds,
    employees.map((e) => ({ ...e, secondaryDepartmentIds: e.secondaryDepartments.map((d) => d.departmentId) })),
  );
  return [...new Set([userId, ...members])];
}

/** Lựa chọn phạm vi người đăng nhập được thấy. */
export async function myWorkScopes(session: AuthzSession): Promise<MyWorkScope[]> {
  const team = await loadTeamUserIds(session.user.id);
  return availableScopes({ isTeamHead: team.length > 0, isAdmin: isSystemAdmin(session) });
}

/** Người được giao trong phạm vi (đã kiểm quyền) — "all" = Toàn công ty. */
async function scopeAssignees(session: AuthzSession, scope: MyWorkScope): Promise<string[] | "all"> {
  if (scope === "mine") return [session.user.id];
  if (scope === "company") {
    if (!isSystemAdmin(session)) throw new ActionError(MY_WORK_SCOPE_DENIED);
    return "all";
  }
  const team = await loadTeamUserIds(session.user.id);
  if (team.length === 0) throw new ActionError(MY_WORK_SCOPE_DENIED);
  return team;
}

/** Dữ liệu My Tasks theo phạm vi — kiểm quyền phạm vi trước, rồi nạp việc trong phạm vi + việc chờ tôi duyệt. */
export async function loadMyWorkForScope(session: AuthzSession, scope: MyWorkScope, now: Date = new Date()): Promise<MyWorkData> {
  const assignees = await scopeAssignees(session, scope);
  const waiting = await loadWaitingTargets(session);
  return loadMyWork(session, { scope, assignees, waiting }, now);
}
