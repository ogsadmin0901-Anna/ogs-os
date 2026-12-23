import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthzSession } from "@/lib/authz";
import { canViewAllWorkItems } from "@/lib/all-work/all-work-access";
import { loadMyTaskDayMarks, loadMyWork, loadMyWorkByDeadline, type MyWorkQuery } from "@/lib/my-work";
import { MY_WORK_SCOPE_DENIED, availableScopes, teamDepartmentIds, teamMemberUserIds } from "@/lib/my-work-scope-model";
import type { Ymd } from "@/lib/calendar-time";
import type { MyTaskDayMarks, MyWorkData, MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";

// Phạm vi xem của tab My Tasks (OGS-56) — kiểm ở SERVER theo tài khoản đăng nhập (không có ô giả lập vai trò). Luật: my-work-scope-model.ts.
// Team = Trưởng phòng trên Sơ đồ tổ chức (HrDepartment.headEmployeeId → Employee.userId), Toàn công ty = Admin hệ thống hoặc quyền
// "Xem tất cả việc" (OGS-141 — canViewAllWorkItems; Toàn công ty đọc việc ở MỌI space, kể cả space chưa là thành viên, vẫn theo Mức
// bảo mật — src/lib/my-work.ts). Phạm vi không được phép → ActionError. Tab "AI cần tôi xử lý" (OGS-151) không theo phạm vi: loadMyWork
// tự kiểm Admin hệ thống.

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
  const [team, canViewCompany] = await Promise.all([loadTeamUserIds(session.user.id), canViewAllWorkItems(session)]);
  return availableScopes({ isTeamHead: team.length > 0, canViewCompany });
}

/** Người được giao trong phạm vi (đã kiểm quyền) — "all" = Toàn công ty. */
async function scopeAssignees(session: AuthzSession, scope: MyWorkScope): Promise<string[] | "all"> {
  if (scope === "mine") return [session.user.id];
  if (scope === "company") {
    if (!(await canViewAllWorkItems(session))) throw new ActionError(MY_WORK_SCOPE_DENIED);
    return "all";
  }
  const team = await loadTeamUserIds(session.user.id);
  if (team.length === 0) throw new ActionError(MY_WORK_SCOPE_DENIED);
  return team;
}

/**
 * Dữ liệu My Tasks theo phạm vi — kiểm quyền phạm vi trước, rồi nạp việc trong phạm vi + Deal + tab AI (Admin).
 * OGS-179: việc chờ tôi duyệt không nạp ở đây nữa — chỉ ở nút "Chờ tôi duyệt" (src/lib/approvals).
 * OGS-173: `plan` = chế độ Ngày / Tuần / Tháng + ngày mốc → tải theo khoảng ngày đó (thiếu = Ngày của hôm nay).
 */
export async function loadMyWorkForScope(
  session: AuthzSession,
  scope: MyWorkScope,
  now: Date = new Date(),
  plan: MyWorkQuery["plan"] = null,
): Promise<MyWorkData> {
  const assignees = await scopeAssignees(session, scope);
  return loadMyWork(session, { scope, assignees, companyWide: scope === "company", plan }, now);
}

/** Chấm lịch nhỏ (OGS-187) của tháng chứa `month` theo phạm vi — kiểm quyền phạm vi như loadMyWorkForScope. */
export async function loadDayMarksForScope(session: AuthzSession, scope: MyWorkScope, month: Ymd, now: Date = new Date()): Promise<MyTaskDayMarks> {
  const assignees = await scopeAssignees(session, scope);
  return loadMyTaskDayMarks(session, { scope, assignees, companyWide: scope === "company" }, month, now);
}

/** Phạm vi rộng nhất người đăng nhập được xem (Toàn công ty > Team > Của tôi) — trang Lịch (OGS-208). */
export async function widestWorkScope(session: AuthzSession): Promise<MyWorkScope> {
  const scopes = await myWorkScopes(session);
  return scopes.includes("company") ? "company" : scopes.includes("team") ? "team" : "mine";
}

/**
 * OGS-208 — việc có hạn trong [start, end] của trang Lịch theo phạm vi (kiểm quyền như màn Công việc) + người trong phạm vi
 * ("all" = Toàn công ty) để dựng danh sách lọc PIC chỉ gồm người mình được xem.
 */
export async function loadCalendarWorkForScope(
  session: AuthzSession,
  scope: MyWorkScope,
  range: { start: Ymd; end: Ymd },
  now: Date = new Date(),
): Promise<{ entries: MyWorkEntry[]; capped: boolean; people: readonly string[] | "all" }> {
  const assignees = await scopeAssignees(session, scope);
  const work = await loadMyWorkByDeadline(session, { scope, assignees, companyWide: scope === "company" }, range, now);
  return { ...work, people: assignees };
}
