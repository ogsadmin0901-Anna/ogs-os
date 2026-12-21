import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { ReassignQueue } from "@/components/users/reassign-queue";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";

// Hàng chờ phân công lại (OGS-168) — mục con của tab "Tài khoản & quyền" (People — OGS-204). Cần quyền users.reassign (CEO, People (v63_ppl); Admin qua
// bypass); gõ thẳng URL khi không có → về Việc của tôi kèm "Không có quyền". Dữ liệu tải ở client (getReassignQueue kiểm lại quyền).
export default async function HrReassignPage() {
  const t = await getTranslations("app.dashboard.hr.reassign.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const nav = await loadHrNavAccess(session, viewer);
  if (!nav.canReassign) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("title")}</h1>
        <p className="text-[13px] text-slate-500">{t("subtitle")}</p>
      </div>
      <HrNav access={nav} />
      <ReassignQueue />
    </div>
  );
}
