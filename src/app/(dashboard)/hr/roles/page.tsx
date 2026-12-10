import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { RolesManager } from "@/components/roles/roles-manager";
import { requireHrViewer } from "@/lib/hr/access";
import { loadRolesPageData } from "@/lib/rbac/roles-page-data";

// Tab "Phân quyền" của 06 Nhân sự (OGS-87) — dùng lại màn Vai trò (/roles): cần roles.view để vào; sửa cần roles.manage
// (Admin, CEO). HR chỉ có roles.view → ma trận chỉ xem, không nút sửa, không thấy danh sách người dùng (không users.view).
export default async function HrRolesPage() {
  const { session, viewer } = await requireHrViewer();
  const data = await loadRolesPageData(session);
  if (!data) redirect("/hr/employees");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Nhân sự</h1>
        <p className="text-[13px] text-slate-500">
          Vai trò và quyền toàn app theo menu. Mỗi người giữ một hoặc nhiều vai trò; quyền là hợp các vai trò. Admin luôn có mọi quyền.
        </p>
      </div>
      <HrNav canManage={viewer.canManage} canViewRoles />
      <RolesManager {...data} />
    </div>
  );
}
