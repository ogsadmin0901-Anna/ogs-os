import { HrNav } from "@/components/hr/hr-ui";
import { EmployeeList } from "@/components/hr/employee-list";
import { requireHrViewer } from "@/lib/hr/access";
import { loadCatalogOptions } from "@/lib/hr/queries";
import { canAccessSalary } from "@/lib/hr/salary-server";

// S1 — Danh sách nhân viên (OGS-13). Ai đăng nhập cũng vào được; dữ liệu lọc theo quyền ở server (actions/hr-employees).
export default async function HrEmployeesPage() {
  const { session, viewer } = await requireHrViewer();
  const [catalogs, canSalary] = await Promise.all([loadCatalogOptions(), canAccessSalary(session.user.id)]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Nhân sự</h1>
        <p className="text-[13px] text-slate-500">Ai làm gì, thuộc phòng ban nào, ai quản lý, ai phụ trách kênh nào.</p>
      </div>
      <HrNav canManage={viewer.canManage} />
      <EmployeeList canManage={viewer.canManage} canExport={viewer.canManage || canSalary} catalogs={catalogs} />
    </div>
  );
}
