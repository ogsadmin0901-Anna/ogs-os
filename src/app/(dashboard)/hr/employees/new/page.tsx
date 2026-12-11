import { redirect } from "next/navigation";
import { EmployeeWizard } from "@/components/hr/employee-wizard";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { loadCatalogOptions, loadCellOwners, loadEmployeePickOptions } from "@/lib/hr/queries";

// S3 — Thêm nhân viên (OGS-13, chỉ hr.manage).
export default async function HrEmployeeNewPage() {
  const { viewer } = await requireHrDirectoryPage();
  if (!viewer.canManage) redirect("/hr/employees");
  const [catalogs, people, cellOwners] = await Promise.all([
    loadCatalogOptions(),
    loadEmployeePickOptions(),
    loadCellOwners(),
  ]);
  return <EmployeeWizard initial={null} catalogs={catalogs} people={people} cellOwners={cellOwners} />;
}
