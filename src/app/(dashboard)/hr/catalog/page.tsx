import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { HrCatalog } from "@/components/hr/hr-catalog";
import { requireHrViewer } from "@/lib/hr/access";
import { loadCatalogOptions, loadCatalogUsage, loadEmployeePickOptions } from "@/lib/hr/queries";

// S6 — Danh mục Nhân sự (OGS-13, chỉ hr.manage).
export default async function HrCatalogPage() {
  const { viewer } = await requireHrViewer();
  if (!viewer.canManage) redirect("/hr/employees");
  const [catalogs, usage, people] = await Promise.all([loadCatalogOptions(), loadCatalogUsage(), loadEmployeePickOptions()]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Nhân sự</h1>
        <p className="text-[13px] text-slate-500">Danh mục dùng chung cho hồ sơ nhân viên và phân công kênh.</p>
      </div>
      <HrNav canManage />
      <HrCatalog catalogs={catalogs} usage={usage} people={people} />
    </div>
  );
}
