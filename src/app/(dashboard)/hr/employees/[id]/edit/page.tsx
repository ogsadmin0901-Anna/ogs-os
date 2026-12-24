import { notFound, redirect } from "next/navigation";
import { EmployeeWizard } from "@/components/hr/employee-wizard";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { isId } from "@/lib/ids";
import { loadCatalogOptions, loadCellOwners, loadEmployeeFormValues, loadEmployeePickOptions } from "@/lib/hr/queries";
import { can } from "@/lib/rbac/can";

// S3 — Sửa hồ sơ nhân viên (OGS-13, chỉ hr.manage). Hồ sơ tự tạo chưa có mã NV → bắt buộc nhập khi lưu.
export default async function HrEmployeeEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, viewer } = await requireHrDirectoryPage();
  if (!viewer.canManage) redirect(isId(id) ? `/hr/employees/${id}` : "/hr/employees");
  const initial = isId(id) ? await loadEmployeeFormValues(id) : null;
  if (!initial) notFound();
  const [catalogs, people, cellOwners, canResetPassword] = await Promise.all([
    loadCatalogOptions(),
    loadEmployeePickOptions(),
    loadCellOwners(),
    // OGS-236: nút "Đặt lại mật khẩu" ở bước 5 — chỉ người có users.edit (Admin / CEO); máy chủ kiểm lại khi lưu.
    initial.accountUserId ? can(session.user.id, "users.edit") : Promise.resolve(false),
  ]);
  return (
    <EmployeeWizard initial={initial} catalogs={catalogs} people={people} cellOwners={cellOwners} canResetPassword={canResetPassword} />
  );
}
