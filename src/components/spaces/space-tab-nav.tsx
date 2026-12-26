"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { cn } from "@/lib/utils";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import type { SpaceMenuItem } from "@/lib/space-menu-model";
import { isSpaceSettingsPath, isWorkItemDetailPath } from "@/lib/app-shell/app-nav-model";
import { isClientsAreaPath } from "@/lib/crm/clients-screen-model";
import { useTranslations } from "next-intl";
import { withSharedParams } from "@/lib/space-work-filter";

/**
 * Bộ tab mặc định của space CRM (trước cấu hình Cài đặt → Menu) — bản đối chiếu với menu CRM của app: src/lib/crm/crm-tabs.test.ts
 * đọc khối này. Thanh tab hiển thị lấy từ src/lib/space-menu-model.ts (baseSpaceMenu); space-menu-model.test.ts kiểm hai
 * bản luôn khớp. Kanban khách hàng không có tab riêng (OGS-16: đã bỏ hẳn, /customer-kanban chuyển về /customers).
 * OGS-238: không còn tab Cài đặt — cài đặt space mở từ Hệ thống → Không gian.
 */
// i18n-ignore — bản đối chiếu cho menu app (khớp baseSpaceMenu, test space-menu-model.test.ts), không hiển thị.
export const CRM_DEFAULT_TABS = {
  CRM: [
    { label: "Backlog", suffix: "" },
    { label: "Việc", suffix: "/board" },
    { label: "Khách hàng", suffix: "/customers" },
    { label: "Dự án", suffix: "/projects" },
    { label: "Tình trạng KH", suffix: "/pipeline" },
    { label: "Sheets", suffix: "/sheets" },
    { label: "Timeline", suffix: "/timeline" },
    { label: "Dashboard", suffix: "/dashboard" },
    { label: "Search", suffix: "/search" },
  ],
} as const;

interface SpaceTabNavProps {
  spaceId: string;
  /**
   * Các mục menu đã tính ở layout phía server (src/lib/space-menu-model.ts): luật loại space (Scrum mới có Discovery /
   * Roadmap / Projects; space có bảng Feedback thì Discovery mở /feedback) rồi cấu hình Cài đặt → Menu (ẩn + thứ tự).
   */
  tabs: SpaceMenuItem[];
  /** Số nhỏ cạnh tên tab theo suffix, vd { "/discovery": số đề xuất đang chờ quyết định }. 0 → không hiện. */
  badges?: Record<string, number>;
  /**
   * OGS-284: space loại Dự án — 4 tab dùng chung 1 bộ lọc: link tab mang theo tham số lọc chung đang có trên URL (q, assignee, manager,
   * sprint, project, due… — src/lib/space-work-filter.ts) → chuyển tab vẫn giữ lọc. CRM / HR & FIN không bật.
   */
  shareFilters?: boolean;
}

export function SpaceTabNav({ spaceId, tabs, badges = {}, shareFilters = false }: SpaceTabNavProps) {
  const tr = useTranslations("components.spaces.spaceTabNav");
  const tm = useTranslations("common.spaceMenu");
  const pathname = usePathname();
  // Cập nhật cả khi bộ lọc ghi URL bằng history.replaceState (Next đồng bộ useSearchParams với history API).
  const searchParams = useSearchParams();
  const base = `/spaces/${spaceId}`;
  // OGS-238: trang cài đặt space (mở từ Hệ thống → Không gian) không hiện thanh tab việc của space. Kiểm theo URL ở trình duyệt vì
  // layout space không render lại khi chuyển trang trong app.
  // OGS-247: màn Khách hàng (V6.3) có 6 tab riêng ở cấp trang — không hiện thanh tab cũ của space trong cả nhánh /customers.
  if (isSpaceSettingsPath(pathname) || isClientsAreaPath(pathname)) return null;

  // Thanh tab chung (OGS-100, OGS-227): 1 hàng chỉ vuốt ngang, mép còn tab bị che thì mờ dần, tab đang mở tự vào giữa tầm nhìn.
  return (
    // OGS-262: trang chi tiết việc trên điện thoại không hiện thanh tab (tab đang sáng lặp tên trang) — về space bằng breadcrumb của trang.
    <ScrollTabsNav ariaLabel={tr("cacTabCuaKhongGian")} activeKey={pathname} data-space-tabs
      className={cn(OS_TAB_BAR_CLASS, isWorkItemDetailPath(pathname) && "max-md:hidden")}>
      {tabs.map((tab) => {
        const href = shareFilters ? withSharedParams(`${base}${tab.suffix}`, searchParams?.toString() ?? "") : `${base}${tab.suffix}`;
        // Tab lồng nhau (vd /a và /a/b): chỉ tab khớp dài nhất sáng.
        const matches = (suffix: string) => pathname === `${base}${suffix}` || pathname.startsWith(`${base}${suffix}/`);
        const isActive = tab.suffix === ""
          ? pathname === base || pathname === `${base}/`
          : matches(tab.suffix) && !tabs.some((t) => t.suffix.length > tab.suffix.length && t.suffix.startsWith(tab.suffix) && matches(t.suffix));
        return (
          <Link key={tab.code} href={href} aria-current={isActive ? "page" : undefined}
            className={cn(osTabClass(isActive), "min-h-11 text-[14px] md:min-h-10 md:text-[13px]")}>
            {tm.has(tab.labelKey ?? tab.code) ? tm(tab.labelKey ?? tab.code) : tab.label}
            {(badges[tab.suffix] ?? 0) > 0 && (
              <>
                <span aria-hidden className="ml-1.5 rounded-full bg-violet-100 px-1.5 text-[10px] font-bold leading-4 tabular-nums text-violet-700">
                  {badges[tab.suffix]}
                </span>
                <span className="sr-only"> {tr("dangChoQuyetDinh", { value: badges[tab.suffix] })}</span>
              </>
            )}
          </Link>
        );
      })}
    </ScrollTabsNav>
  );
}
