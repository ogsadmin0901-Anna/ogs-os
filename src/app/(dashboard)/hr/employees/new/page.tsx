import { redirect } from "next/navigation";
import { EmployeeWizard } from "@/components/hr/employee-wizard";
import { requireHrViewer } from "@/lib/hr/access";
import { getHrLocale } from "@/lib/hr/hr-locale";
import { loadCatalogOptions, loadCellOwners, loadEmployeePickOptions } from "@/lib/hr/queries";

// S3 — Thêm nhân viên (OGS-13, chỉ hr.manage).
export default async function HrEmployeeNewPage() {
  const { viewer } = await requireHrViewer();
  if (!viewer.canManage) redirect("/hr/employees");
  const [catalogs, people, cellOwners, locale] = await Promise.all([
    loadCatalogOptions(),
    loadEmployeePickOptions(),
    loadCellOwners(),
    getHrLocale(),
  ]);
  return <EmployeeWizard initial={null} catalogs={catalogs} people={people} cellOwners={cellOwners} locale={locale} />;
}
