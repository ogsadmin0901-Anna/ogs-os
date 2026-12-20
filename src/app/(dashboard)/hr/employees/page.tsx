import { HrNav } from "@/components/hr/hr-ui";
import { EmployeeList } from "@/components/hr/employee-list";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { loadCatalogOptions } from "@/lib/hr/queries";
import { canAccessSalary } from "@/lib/hr/salary-server";
import { getTranslations } from "next-intl/server";
import { can } from "@/lib/rbac/can";

// S1 — Danh sách nhân viên (OGS-13). Ai đăng nhập cũng vào được; dữ liệu lọc theo quyền ở server (actions/hr-employees).
export default async function HrEmployeesPage() {
  const t = await getTranslations("app.dashboard.hr.employees.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [catalogs, canSalary, canViewRoles, canReassign] = await Promise.all([
    loadCatalogOptions(),
    canAccessSalary(session.user.id),
    can(session.user.id, "roles.view"),
    can(session.user.id, "users.reassign"),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">{t("aiLamGiThuocPhong")}</p>
      </div>
      <HrNav canManage={viewer.canManage} canViewRoles={canViewRoles} canReassign={canReassign} />
      <EmployeeList canManage={viewer.canManage} canExport={viewer.canManage || canSalary} catalogs={catalogs} />
    </div>
  );
}
