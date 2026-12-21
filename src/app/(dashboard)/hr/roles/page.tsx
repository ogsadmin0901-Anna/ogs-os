import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { RolesManager } from "@/components/roles/roles-manager";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { loadRolesPageData } from "@/lib/rbac/roles-page-data";
import { getTranslations } from "next-intl/server";

// Mục con "Phân quyền theo vai trò" của tab "Tài khoản & quyền" (People — OGS-204; trước là tab "Phân quyền" — OGS-87) — dùng lại màn Vai trò (/roles): cần roles.view để vào; sửa cần roles.manage
// (Admin, CEO). HR chỉ có roles.view → ma trận chỉ xem, không nút sửa, không thấy danh sách người dùng (không users.view).
export default async function HrRolesPage() {
  const t = await getTranslations("app.dashboard.hr.roles.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const data = await loadRolesPageData(session);
  if (!data) redirect("/hr/employees");
  const nav = await loadHrNavAccess(session, viewer);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">
          {t("vaiTroVaQuyenToan")}
        </p>
      </div>
      <HrNav access={nav} />
      <RolesManager {...data} />
    </div>
  );
}
