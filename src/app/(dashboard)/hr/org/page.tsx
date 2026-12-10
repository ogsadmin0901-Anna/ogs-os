import { HrNav } from "@/components/hr/hr-ui";
import { OrgChart } from "@/components/hr/org-chart";
import { requireHrViewer } from "@/lib/hr/access";
import { loadOrgChart } from "@/lib/hr/queries";
import { can } from "@/lib/rbac/can";

// Sơ đồ tổ chức (OGS-21) — ai vào được Nhân sự cũng xem; sửa Trưởng phòng / phòng ban ở Danh mục, phòng kiêm nhiệm ở hồ sơ NV
// (hr.manage, kiểm ở action).
export default async function HrOrgPage() {
  const { session, viewer } = await requireHrViewer();
  const [data, canViewRoles] = await Promise.all([loadOrgChart(), can(session.user.id, "roles.view")]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Nhân sự</h1>
        <p className="text-[13px] text-slate-500">Cơ cấu phòng ban, trưởng phòng và thành viên từng phòng.</p>
      </div>
      <HrNav canManage={viewer.canManage} canViewRoles={canViewRoles} />
      <OrgChart departments={data.departments} members={data.members} canManage={viewer.canManage} />
    </div>
  );
}
