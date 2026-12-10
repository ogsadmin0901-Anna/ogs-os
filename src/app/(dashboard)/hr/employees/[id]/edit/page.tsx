import { notFound, redirect } from "next/navigation";
import { EmployeeWizard } from "@/components/hr/employee-wizard";
import { requireHrViewer } from "@/lib/hr/access";
import { getHrLocale } from "@/lib/hr/hr-locale";
import { isId } from "@/lib/ids";
import { loadCatalogOptions, loadCellOwners, loadEmployeeFormValues, loadEmployeePickOptions } from "@/lib/hr/queries";

// S3 — Sửa hồ sơ nhân viên (OGS-13, chỉ hr.manage). Hồ sơ tự tạo chưa có mã NV → bắt buộc nhập khi lưu.
export default async function HrEmployeeEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { viewer } = await requireHrViewer();
  if (!viewer.canManage) redirect(isId(id) ? `/hr/employees/${id}` : "/hr/employees");
  const initial = isId(id) ? await loadEmployeeFormValues(id) : null;
  if (!initial) notFound();
  const [catalogs, people, cellOwners, locale] = await Promise.all([
    loadCatalogOptions(),
    loadEmployeePickOptions(),
    loadCellOwners(),
    getHrLocale(),
  ]);
  return <EmployeeWizard initial={initial} catalogs={catalogs} people={people} cellOwners={cellOwners} locale={locale} />;
}
