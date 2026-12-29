"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

const NAV_BY_TYPE = (t: Translate): Record<string, { href: string; label: string; adminOnly?: boolean }[]> => ({
  SCRUM: [
    { href: "", label: t("general") },
    { href: "/roles", label: t("vaiTroPhanQuyen") },
    { href: "/work-types", label: t("workTypes") },
    { href: "/fields", label: t("fields") },
    { href: "/layout", label: t("layout") },
    // Thứ tự + ẩn / hiện mục trên thanh menu của space (OGS-1).
    { href: "/menu", label: t("menu") },
    // OGS-112: nhập dự án từ SALES Sheet (giữ Project_ID) — chỉ Admin (máy chủ kiểm lại ở trang + mọi action).
    { href: "/project-import", label: t("nhapDuAn"), adminOnly: true },
    { href: "/enterprise", label: t("enterprise") },
  ],
  CRM: [
    { href: "", label: t("general") },
    { href: "/roles", label: t("vaiTroPhanQuyen") },
    { href: "/work-types", label: t("workTypes") },
    { href: "/fields", label: t("fields") },
    { href: "/layout", label: t("layout") },
    { href: "/menu", label: t("menu") },
    { href: "/pipeline-stages", label: t("pipelineStages") },
    { href: "/customer-stages", label: t("stageKhachHang") },
    { href: "/lead-sources", label: t("nguonLead") },
    // OGS-57: danh mục khách — Ngành, Trạng thái hồ sơ (Pipeline Stage).
    { href: "/industries", label: t("nganh") },
    { href: "/profile-statuses", label: t("trangThaiHoSo") },
    { href: "/service-categories", label: t("serviceCategory") },
    { href: "/customer-groups", label: t("nhomKhachHang") },
    // OGS-59: đối tác giới thiệu khách.
    { href: "/partners", label: t("doiTac") },
    { href: "/campaign-reasons", label: t("lyDoThatBaiChien") },
    { href: "/customer-fields", label: t("customerFields") },
    // OGS-92: nhập khách từ SALES Sheet — chỉ Admin (máy chủ kiểm lại ở trang + mọi action).
    { href: "/customer-import", label: t("nhapKhach"), adminOnly: true },
    // OGS-131: dự án khách nằm ở Clients → Nhập dự án (OGS-112) dùng được ở space CRM.
    { href: "/project-import", label: t("nhapDuAn"), adminOnly: true },
    { href: "/enterprise", label: t("enterprise") },
  ],
  // OGS-355: space mẫu Đơn giản — chỉ phần chung, vai trò, loại việc, menu (không Nhập dự án / Enterprise / danh mục CRM).
  SIMPLE: [
    { href: "", label: t("general") },
    { href: "/roles", label: t("vaiTroPhanQuyen") },
    { href: "/work-types", label: t("workTypes") },
    { href: "/menu", label: t("menu") },
  ],
  // OGS-148: space HR & FIN — không có trường / bố cục / Enterprise; thêm "Mẫu việc định kỳ".
  HR_FIN: [
    { href: "", label: t("general") },
    { href: "/roles", label: t("vaiTroPhanQuyen") },
    { href: "/work-types", label: t("workTypes") },
    { href: "/recurring", label: t("mauViecDinhKy") },
  ],
});

export function SettingsNav({ spaceId, spaceType, isAdmin = false }: { spaceId: string; spaceType: string; isAdmin?: boolean }) {
  const t = useTranslations("components.spaces.settingsNav");
  const pathname = usePathname();
  const basePath = `/spaces/${spaceId}/settings`;
  const nav = (NAV_BY_TYPE(t)[spaceType] ?? NAV_BY_TYPE(t).SCRUM).filter((item) => !item.adminOnly || isAdmin);

  return (
    // Điện thoại: hàng ngang cuộn được trên nội dung; từ md: cột dọc bên trái.
    <nav
      aria-label={t("caiDatSpace")}
      className="-mx-1 flex shrink-0 gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:mx-0 md:w-[160px] md:flex-col md:gap-0.5 md:overflow-visible md:px-0 md:pb-0 md:pt-2 [&::-webkit-scrollbar]:hidden"
    >
      {nav.map((item) => {
        const fullHref = `${basePath}${item.href}`;
        const isActive = item.href === ""
          ? pathname === basePath || pathname === basePath + "/"
          : pathname.startsWith(fullHref);

        return (
          <Link key={item.href} href={fullHref}
            aria-current={isActive ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-2 py-1.5 text-[12px] transition-colors md:whitespace-normal ${
              isActive
                ? "bg-blue-50 text-blue-700 font-semibold"
                : "text-slate-600 hover:bg-slate-100"
            }`}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
