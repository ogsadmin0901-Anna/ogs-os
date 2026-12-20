import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { HrCatalog } from "@/components/hr/hr-catalog";
import { requireHrDirectoryPage } from "@/lib/hr/access";
import { loadCatalogOptions, loadCatalogUsage } from "@/lib/hr/queries";
import { can } from "@/lib/rbac/can";
import { getTranslations } from "next-intl/server";

// S6 — Danh mục Nhân sự (OGS-13, chỉ hr.manage).
export default async function HrCatalogPage() {
  const t = await getTranslations("app.dashboard.hr.catalog.page");
  const { session, viewer } = await requireHrDirectoryPage();
  if (!viewer.canManage) redirect("/hr/employees");
  const [catalogs, usage, canViewRoles, canReassign] = await Promise.all([
    loadCatalogOptions(),
    loadCatalogUsage(),
    can(session.user.id, "roles.view"),
    can(session.user.id, "users.reassign"),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">{t("danhMucDungChungCho")}</p>
      </div>
      <HrNav canManage canViewRoles={canViewRoles} canReassign={canReassign} />
      <HrCatalog catalogs={catalogs} usage={usage} />
    </div>
  );
}
