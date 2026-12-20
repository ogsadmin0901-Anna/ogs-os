import { HrNav } from "@/components/hr/hr-ui";
import { OrgChart } from "@/components/hr/org-chart";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { loadOrgChart } from "@/lib/hr/queries";
import { getTranslations } from "next-intl/server";
import { can } from "@/lib/rbac/can";

// Sơ đồ tổ chức (OGS-21) — ai vào được Nhân sự cũng xem; sửa phòng ban ở Danh mục, phòng kiêm nhiệm ở hồ sơ NV
// (hr.manage, kiểm ở action).
export default async function HrOrgPage() {
  const t = await getTranslations("app.dashboard.hr.org.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [data, canViewRoles, canReassign] = await Promise.all([
    loadOrgChart(),
    can(session.user.id, "roles.view"),
    can(session.user.id, "users.reassign"),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">{t("coCauPhongBan")}</p>
      </div>
      <HrNav canManage={viewer.canManage} canViewRoles={canViewRoles} canReassign={canReassign} />
      <OrgChart departments={data.departments} members={data.members} canManage={viewer.canManage} />
    </div>
  );
}
