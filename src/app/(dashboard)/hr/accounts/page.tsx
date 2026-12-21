import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { UserManagement } from "@/components/users/user-management";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";
import { loadUserManagementData } from "@/lib/users/user-management-page-data";

// Tab "Tài khoản & quyền" của People (OGS-204) — mục con "Tài khoản" = màn Tài khoản của OGS-168 (/users), cùng dữ liệu, cùng action
// (mỗi action tự kiểm quyền lại). Cần quyền vào khu Nhân sự / People + users.view; thiếu → về Việc của tôi kèm "Không có quyền".
// Mục con khác của tab: Phân quyền theo vai trò (/hr/roles), Hàng chờ phân công lại (/hr/reassign).
export default async function HrAccountsPage() {
  const t = await getTranslations("app.dashboard.hr.accounts.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [data, nav] = await Promise.all([loadUserManagementData(session), loadHrNavAccess(session, viewer)]);
  if (!data) {
    // Không xem được Tài khoản nhưng còn mục con khác của tab (vd HR chỉ có roles.view) → mở mục đó thay vì báo lỗi.
    if (nav.canViewRoles) redirect("/hr/roles");
    if (nav.canReassign) redirect("/hr/reassign");
    redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("title")}</h1>
        <p className="text-[13px] text-slate-500">{t("subtitle")}</p>
      </div>
      <HrNav access={nav} />
      <UserManagement {...data.props} />
    </div>
  );
}
