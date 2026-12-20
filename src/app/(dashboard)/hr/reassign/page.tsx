import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { ReassignQueue } from "@/components/users/reassign-queue";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { can } from "@/lib/rbac/can";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";

// Hàng chờ phân công lại (OGS-168) — tab của 06 Nhân sự & Phân quyền. Cần quyền users.reassign (CEO, People (v63_ppl); Admin qua
// bypass); gõ thẳng URL khi không có → về Việc của tôi kèm "Không có quyền". Dữ liệu tải ở client (getReassignQueue kiểm lại quyền).
export default async function HrReassignPage() {
  const t = await getTranslations("app.dashboard.hr.reassign.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [canReassign, canViewRoles] = await Promise.all([
    can(session.user.id, "users.reassign"),
    can(session.user.id, "roles.view"),
  ]);
  if (!canReassign) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("title")}</h1>
        <p className="text-[13px] text-slate-500">{t("subtitle")}</p>
      </div>
      <HrNav canManage={viewer.canManage} canViewRoles={canViewRoles} canReassign />
      <ReassignQueue />
    </div>
  );
}
