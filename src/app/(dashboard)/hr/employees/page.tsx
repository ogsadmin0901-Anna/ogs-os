import { HrNav } from "@/components/hr/hr-ui";
import { EmployeeList } from "@/components/hr/employee-list";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { loadCatalogOptions } from "@/lib/hr/queries";
import { getTranslations } from "next-intl/server";
import { EMPLOYEE_STATUSES } from "@/lib/hr/hr-model";

// S1 — Danh sách nhân viên (OGS-13) = tab "All Staff" của People (OGS-204). Cần quyền vào khu Nhân sự / People; dữ liệu lọc theo quyền
// ở server (actions/hr-employees — Ngày sinh chỉ hr.manage).
// OGS-417: mở sẵn bộ lọc từ link ?status=&departmentId= (ô KPI của tab Tổng quan) — giá trị lạ / ngoài quyền bị bỏ qua.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const firstParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function HrEmployeesPage({ searchParams }: { searchParams: SearchParams }) {
  const t = await getTranslations("app.dashboard.hr.employees.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [catalogs, nav, params] = await Promise.all([loadCatalogOptions(), loadHrNavAccess(session, viewer), searchParams]);
  const status = firstParam(params.status);
  const departmentId = firstParam(params.departmentId);
  const initialFilters = {
    // Người không có hr.manage không lọc được Nghỉ việc (như ô chọn Trạng thái).
    ...((EMPLOYEE_STATUSES as readonly string[]).includes(status) && (viewer.canManage || status !== "RESIGNED") ? { status } : {}),
    ...(catalogs.department.some((d) => d.id === departmentId) ? { departmentId } : {}),
  };
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] text-slate-500">{t("aiLamGiThuocPhong")}</p>
      </div>
      <HrNav access={nav} />
      <EmployeeList canManage={viewer.canManage} canExport={viewer.canManage || nav.canSalary} catalogs={catalogs} initialFilters={initialFilters} />
    </div>
  );
}
