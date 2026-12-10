"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_BY_TYPE: Record<string, { href: string; label: string; adminOnly?: boolean }[]> = {
  SCRUM: [
    { href: "", label: "General" },
    { href: "/roles", label: "Vai trò & phân quyền" },
    { href: "/work-types", label: "Work Types" },
    { href: "/fields", label: "Fields" },
    { href: "/layout", label: "Layout" },
    // Thứ tự + ẩn / hiện mục trên thanh menu của space (OGS-1).
    { href: "/menu", label: "Menu" },
    // OGS-112: nhập dự án từ SALES Sheet (giữ Project_ID) — chỉ Admin (máy chủ kiểm lại ở trang + mọi action).
    { href: "/project-import", label: "Nhập dự án", adminOnly: true },
    { href: "/enterprise", label: "Enterprise" },
  ],
  CRM: [
    { href: "", label: "General" },
    { href: "/roles", label: "Vai trò & phân quyền" },
    { href: "/work-types", label: "Work Types" },
    { href: "/fields", label: "Fields" },
    { href: "/layout", label: "Layout" },
    { href: "/menu", label: "Menu" },
    { href: "/pipeline-stages", label: "Pipeline Stages" },
    { href: "/customer-stages", label: "Stage khách hàng" },
    { href: "/lead-sources", label: "Nguồn lead" },
    // OGS-57: danh mục khách — Ngành, Trạng thái hồ sơ (Pipeline Stage).
    { href: "/industries", label: "Ngành" },
    { href: "/profile-statuses", label: "Trạng thái hồ sơ" },
    { href: "/service-categories", label: "Service Category" },
    { href: "/customer-groups", label: "Nhóm khách hàng" },
    // OGS-59: đối tác giới thiệu khách.
    { href: "/partners", label: "Đối tác" },
    { href: "/campaign-reasons", label: "Lý do thất bại (Chiến dịch)" },
    { href: "/customer-fields", label: "Customer Fields" },
    // OGS-92: nhập khách từ SALES Sheet — chỉ Admin (máy chủ kiểm lại ở trang + mọi action).
    { href: "/customer-import", label: "Nhập khách", adminOnly: true },
    { href: "/enterprise", label: "Enterprise" },
  ],
};

export function SettingsNav({ spaceId, spaceType, isAdmin = false }: { spaceId: string; spaceType: string; isAdmin?: boolean }) {
  const pathname = usePathname();
  const basePath = `/spaces/${spaceId}/settings`;
  const nav = (NAV_BY_TYPE[spaceType] ?? NAV_BY_TYPE.SCRUM).filter((item) => !item.adminOnly || isAdmin);

  return (
    // Điện thoại: hàng ngang cuộn được trên nội dung; từ md: cột dọc bên trái.
    <nav
      aria-label="Cài đặt space"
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
