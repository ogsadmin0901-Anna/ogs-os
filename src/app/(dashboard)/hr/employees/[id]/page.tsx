import { notFound } from "next/navigation";
import { EmployeeProfile } from "@/components/hr/employee-profile";
import { requireHrViewer } from "@/lib/hr/access";
import { getHrLocale } from "@/lib/hr/hr-locale";
import { isId } from "@/lib/ids";
import { loadEmployeeDetail } from "@/lib/hr/queries";
import { canAccessSalary, logHrAccess } from "@/lib/hr/salary-server";

// S2 — Hồ sơ nhân viên (OGS-13). loadEmployeeDetail chỉ trả Cá nhân / Hợp đồng / Lịch sử cho hr.manage và chính chủ.
// Tab "Lương" (OGS-68): chỉ người có quyền hr.salary thấy tab; dữ liệu lương KHÔNG gửi kèm trang — tab tự tải qua action
// getEmployeeSalary (kiểm quyền + log XEM). Link thẳng ?tab=salary mà không có quyền → ghi log "bị từ chối", mở tab Tổng quan.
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
  if (!detail) notFound();
  const [canSalary, locale] = await Promise.all([canAccessSalary(session.user.id), getHrLocale()]);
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
      locale={locale}
    />
  );
}
