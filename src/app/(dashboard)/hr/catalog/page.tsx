import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { HrCatalog } from "@/components/hr/hr-catalog";
import { requireHrViewer } from "@/lib/hr/access";
import { getHrLocale } from "@/lib/hr/hr-locale";
import { loadCatalogOptions, loadCatalogUsage, loadEmployeePickOptions } from "@/lib/hr/queries";
import { can } from "@/lib/rbac/can";

// S6 — Danh mục Nhân sự (OGS-13, chỉ hr.manage).
export default async function HrCatalogPage() {
  const { session, viewer } = await requireHrViewer();
  if (!viewer.canManage) redirect("/hr/employees");
  const [catalogs, usage, people, canViewRoles, locale] = await Promise.all([
    loadCatalogOptions(),
    loadCatalogUsage(),
    loadEmployeePickOptions(),
    can(session.user.id, "roles.view"),
    getHrLocale(),
  ]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Nhân sự</h1>
        <p className="text-[13px] text-slate-500">Danh mục dùng chung cho hồ sơ nhân viên và phân công kênh.</p>
      </div>
      <HrNav canManage canViewRoles={canViewRoles} />
      <HrCatalog catalogs={catalogs} usage={usage} people={people} locale={locale} />
    </div>
  );
}
