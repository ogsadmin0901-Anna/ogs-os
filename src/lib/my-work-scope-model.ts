import { withDescendants } from "@/lib/hr/hr-model";
import type { MyWorkScope } from "@/lib/my-work-types";

// Phạm vi xem của tab My Tasks (OGS-56) — THUẦN, có test (my-work-scope-model.test.ts). Server dùng để kiểm quyền (my-work-scope.ts).
//  - Nhân viên: chỉ "Của tôi".
//  - Trưởng nhóm = Trưởng phòng trên Sơ đồ tổ chức (HrDepartment.headEmployeeId là nhân viên gắn tài khoản của tôi): thêm "Team" =
//    việc giao cho thành viên (phòng chính hoặc kiêm nhiệm, chưa nghỉ việc) của phòng tôi làm Trưởng phòng + mọi phòng con. Phòng tôi
//    chỉ kiêm nhiệm (không làm Trưởng phòng) không tính.
//  - Toàn công ty: Admin hệ thống hoặc vai trò có quyền "Xem tất cả việc" (vai trò CEO — OGS-141, src/lib/all-work/all-work-access.ts).

export const MY_WORK_SCOPE_DENIED = "Bạn không có quyền xem phạm vi này";

export function availableScopes(flags: { isTeamHead: boolean; canViewCompany: boolean }): MyWorkScope[] {
  return ["mine", ...(flags.isTeamHead ? (["team"] as const) : []), ...(flags.canViewCompany ? (["company"] as const) : [])];
}

export interface ScopeDepartment {
  id: string;
  parentId: string | null;
  /** Tài khoản đăng nhập của Trưởng phòng (null = chưa có / Trưởng phòng chưa gắn tài khoản). */
  headUserId: string | null;
}

/** Phòng tôi làm Trưởng phòng + mọi phòng con (rỗng = tôi không là Trưởng phòng nào). */
export function teamDepartmentIds(departments: readonly ScopeDepartment[], userId: string): Set<string> {
  const headed = departments.filter((d) => d.headUserId !== null && d.headUserId === userId).map((d) => d.id);
  if (headed.length === 0) return new Set();
  return withDescendants(headed, new Map(departments.map((d) => [d.id, d.parentId])));
}

export interface ScopeEmployee {
  userId: string | null;
  status: string;
  departmentId: string | null;
  secondaryDepartmentIds: readonly string[];
}

/** Tài khoản của thành viên các phòng `departmentIds` (phòng chính hoặc kiêm nhiệm, chưa nghỉ việc, có tài khoản) — mỗi người 1 lần. */
export function teamMemberUserIds(departmentIds: ReadonlySet<string>, employees: readonly ScopeEmployee[]): string[] {
  const ids = new Set<string>();
  for (const e of employees) {
    if (!e.userId || e.status === "RESIGNED") continue;
    const inTeam = (e.departmentId !== null && departmentIds.has(e.departmentId)) || e.secondaryDepartmentIds.some((id) => departmentIds.has(id));
    if (inTeam) ids.add(e.userId);
  }
  return [...ids];
}
