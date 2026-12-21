import { HrNav } from "@/components/hr/hr-ui";
import { EmployeeList } from "@/components/hr/employee-list";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { loadCatalogOptions } from "@/lib/hr/queries";
import { getTranslations } from "next-intl/server";

// S1 — Danh sách nhân viên (OGS-13) = tab "All Staff" của People (OGS-204). Cần quyền vào khu Nhân sự / People; dữ liệu lọc theo quyền
// ở server (actions/hr-employees — Ngày sinh chỉ hr.manage).
export default async function HrEmployeesPage() {
  const t = await getTranslations("app.dashboard.hr.employees.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [catalogs, nav] = await Promise.all([loadCatalogOptions(), loadHrNavAccess(session, viewer)]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">{t("aiLamGiThuocPhong")}</p>
      </div>
      <HrNav access={nav} />
      <EmployeeList canManage={viewer.canManage} canExport={viewer.canManage || nav.canSalary} catalogs={catalogs} />
    </div>
  );
}
