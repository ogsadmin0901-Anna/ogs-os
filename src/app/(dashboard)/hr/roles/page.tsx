import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { RolesManager } from "@/components/roles/roles-manager";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { loadRolesPageData } from "@/lib/rbac/roles-page-data";
import { can } from "@/lib/rbac/can";
import { getTranslations } from "next-intl/server";

// Tab "Phân quyền" của 06 Nhân sự (OGS-87) — dùng lại màn Vai trò (/roles): cần roles.view để vào; sửa cần roles.manage
// (Admin, CEO). HR chỉ có roles.view → ma trận chỉ xem, không nút sửa, không thấy danh sách người dùng (không users.view).
export default async function HrRolesPage() {
  const t = await getTranslations("app.dashboard.hr.roles.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const data = await loadRolesPageData(session);
  if (!data) redirect("/hr/employees");
  const canReassign = await can(session.user.id, "users.reassign");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">
          {t("vaiTroVaQuyenToan")}
        </p>
      </div>
      <HrNav canManage={viewer.canManage} canViewRoles canReassign={canReassign} />
      <RolesManager {...data} />
    </div>
  );
}
