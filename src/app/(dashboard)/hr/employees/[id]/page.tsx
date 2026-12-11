import { notFound, redirect } from "next/navigation";
import { EmployeeProfile } from "@/components/hr/employee-profile";
import { canViewHrDirectory, requireHrViewer } from "@/lib/hr/access";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";
import { isId } from "@/lib/ids";
import { loadEmployeeDetail } from "@/lib/hr/queries";
import { canAccessSalary, logHrAccess } from "@/lib/hr/salary-server";

// S2 — Hồ sơ nhân viên (OGS-13). loadEmployeeDetail chỉ trả Cá nhân / Hợp đồng / Lịch sử cho hr.manage và chính chủ.
// Tab "Lương" (OGS-68): chỉ người có quyền hr.salary thấy tab; dữ liệu lương KHÔNG gửi kèm trang — tab tự tải qua action
// getEmployeeSalary (kiểm quyền + log XEM). OGS-146: người không có quyền vào Nhân sự chỉ mở hồ sơ của chính mình. Link thẳng ?tab=salary mà không có quyền → ghi log "bị từ chối", mở tab Tổng quan.
export default async function HrEmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { session, viewer } = await requireHrViewer();
  const detail = isId(id) ? await loadEmployeeDetail(viewer, id) : null;
  // OGS-146: thiếu quyền vào Nhân sự & Phân quyền → chỉ mở được hồ sơ của chính mình; hồ sơ người khác → về Trang chủ + "Không có quyền".
  if (detail && !detail.isSelf && !(await canViewHrDirectory(session.user.id))) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  if (!detail) notFound();
  const canSalary = await canAccessSalary(session.user.id);
  const wantSalary = sp.tab === "salary";
  if (wantSalary && !canSalary) {
    await logHrAccess({ actorUserId: session.user.id, action: "VIEW", section: "SALARY", employeeId: detail.id, result: "DENIED" });
  }
  return (
    <EmployeeProfile
      detail={detail}
      canManage={viewer.canManage}
      canSalary={canSalary}
      initialTab={wantSalary && canSalary ? "salary" : undefined}
     
    />
  );
}
