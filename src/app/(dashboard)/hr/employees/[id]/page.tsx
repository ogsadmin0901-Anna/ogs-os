import { notFound } from "next/navigation";
import { EmployeeProfile } from "@/components/hr/employee-profile";
import { requireHrViewer } from "@/lib/hr/access";
import { isId } from "@/lib/ids";
import { loadEmployeeDetail } from "@/lib/hr/queries";

// S2 — Hồ sơ nhân viên (OGS-13). loadEmployeeDetail chỉ trả Cá nhân / Hợp đồng / Lịch sử cho hr.manage và chính chủ.
export default async function HrEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { viewer } = await requireHrViewer();
  const detail = isId(id) ? await loadEmployeeDetail(viewer, id) : null;
  if (!detail) notFound();
  return <EmployeeProfile detail={detail} canManage={viewer.canManage} />;
}
