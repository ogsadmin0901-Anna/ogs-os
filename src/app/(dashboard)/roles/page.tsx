import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { RolesManager } from "@/components/roles/roles-manager";
import { requireAuth } from "@/lib/require-auth";
import { loadRolesPageData } from "@/lib/rbac/roles-page-data";
import { getTranslations } from "next-intl/server";

// Lối vào cũ ở menu người dùng — cùng dữ liệu / quyền với tab Phân quyền ở 06 Nhân sự (/hr/roles, OGS-87).
export default async function RolesPage() {
  const t = await getTranslations("app.dashboard.roles.page");
  const data = await loadRolesPageData(await requireAuth());
  if (!data) redirect("/calendar");

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("rolesPhanQuyen")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {t("quyenToanAppTheoMenu")}
        </p>
      </div>
      <aside
        aria-label={t("quyenTrongSpace")}
        className="flex flex-col gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-[13px] text-slate-700 sm:flex-row sm:items-center"
      >
        <LayoutGrid className="hidden h-4 w-4 shrink-0 text-blue-600 sm:block" aria-hidden />
        <p className="min-w-0 flex-1">
          <span className="font-semibold text-slate-800">{t("quyenTrongTungSpace")}</span> {t("congViecSprintKhachHang")} <span className="font-medium text-slate-800">{t("spaceSettingsVaiTroPhan")}</span>.
        </p>
        <Link
          href="/spaces"
          className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-blue-200 bg-white px-3 text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-50"
        >
          {t("moDanhSachSpace")}
        </Link>
      </aside>
      <RolesManager {...data} />
    </div>
  );
}
