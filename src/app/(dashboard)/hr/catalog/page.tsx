import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { HrCatalog } from "@/components/hr/hr-catalog";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { loadCatalogOptions, loadCatalogUsage } from "@/lib/hr/queries";
import { getTranslations } from "next-intl/server";

// S6 — Danh mục Nhân sự (OGS-13, chỉ hr.manage) — nút phụ của tab "Sơ đồ tổ chức" (OGS-204).
export default async function HrCatalogPage() {
  const t = await getTranslations("app.dashboard.hr.catalog.page");
  const { session, viewer } = await requireHrDirectoryPage();
  if (!viewer.canManage) redirect("/hr/employees");
  const [catalogs, usage, nav] = await Promise.all([loadCatalogOptions(), loadCatalogUsage(), loadHrNavAccess(session, viewer)]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("nhanSu")}</h1>
        <p className="text-[13px] text-slate-500">{t("danhMucDungChungCho")}</p>
      </div>
      <HrNav access={nav} />
      <HrCatalog catalogs={catalogs} usage={usage} />
    </div>
  );
}
