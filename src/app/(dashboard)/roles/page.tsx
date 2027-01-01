import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { RolesManager } from "@/components/roles/roles-manager";
import { requireAuth } from "@/lib/require-auth";
import { loadRolesPageData } from "@/lib/rbac/roles-page-data";
import { getTranslations } from "next-intl/server";
import { canViewHrDirectory } from "@/lib/hr/access";
import { HR_HREF } from "@/lib/hr/people-nav-model";

// Lối vào cũ ở menu người dùng — cùng dữ liệu / quyền với tab Phân quyền ở 06 Nhân sự (/hr/roles, OGS-87).
// OGS-421: chuyển về People → Tài khoản & quyền → Quyền theo vai trò (/hr/roles); người không vào được khu People vẫn mở màn cũ ở đây.
export default async function RolesPage() {
  const t = await getTranslations("app.dashboard.roles.page");
  const session = await requireAuth();
  if (await canViewHrDirectory(session.user.id)) redirect(HR_HREF.roles);
  const data = await loadRolesPageData(session);
  if (!data) redirect("/calendar");

  return (
    <div className="max-w-6xl space-y-4">
      {/* OGS-321: tiêu đề do khung chung in — trang chỉ giữ dòng mô tả. */}
      <p data-page-subtitle className="text-[13px] text-slate-500">{t("quyenToanAppTheoMenu")}</p>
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
