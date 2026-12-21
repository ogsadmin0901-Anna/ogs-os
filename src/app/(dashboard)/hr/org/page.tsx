import { HrNav } from "@/components/hr/hr-ui";
import { OrgChart } from "@/components/hr/org-chart";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { loadOrgChart } from "@/lib/hr/queries";
import { getTranslations } from "next-intl/server";

// Sơ đồ tổ chức (OGS-21) — tab People (OGS-204, nút phụ Danh mục). Ai vào được Nhân sự cũng xem; sửa phòng ban ở Danh mục, phòng kiêm nhiệm ở hồ sơ NV
// (hr.manage, kiểm ở action).
export default async function HrOrgPage() {
  const t = await getTranslations("app.dashboard.hr.org.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [data, nav] = await Promise.all([loadOrgChart(), loadHrNavAccess(session, viewer)]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">{t("coCauPhongBan")}</p>
      </div>
      <HrNav access={nav} />
      <OrgChart departments={data.departments} members={data.members} canManage={viewer.canManage} />
    </div>
  );
}
