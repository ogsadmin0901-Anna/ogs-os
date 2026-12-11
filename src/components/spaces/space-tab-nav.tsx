"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useScrollFade } from "@/components/os/use-scroll-fade";
import { cn } from "@/lib/utils";
import type { SpaceMenuItem } from "@/lib/space-menu-model";
import { useTranslations } from "next-intl";

/**
 * Bộ tab mặc định của space CRM (trước cấu hình Cài đặt → Menu) — bản đối chiếu với menu CRM của app: src/lib/crm/crm-tabs.test.ts
 * đọc khối này. Thanh tab hiển thị lấy từ src/lib/space-menu-model.ts (baseSpaceMenu); space-menu-model.test.ts kiểm hai
 * bản luôn khớp. Kanban khách hàng không có tab riêng (OGS-16: đã bỏ hẳn, /customer-kanban chuyển về /customers).
 */
// i18n-ignore — bản đối chiếu cho menu app (khớp baseSpaceMenu, test space-menu-model.test.ts), không hiển thị.
export const CRM_DEFAULT_TABS = {
  CRM: [
    { label: "Backlog", suffix: "" },
    { label: "Việc", suffix: "/board" },
    { label: "Khách hàng", suffix: "/customers" },
    { label: "Dự án", suffix: "/projects" },
    { label: "Chiến dịch", suffix: "/campaigns" },
    { label: "Pipeline", suffix: "/pipeline" },
    { label: "Sheets", suffix: "/sheets" },
    { label: "Timeline", suffix: "/timeline" },
    { label: "Dashboard", suffix: "/dashboard" },
    { label: "Search", suffix: "/search" },
    { label: "Settings", suffix: "/settings" },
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
}

export function SpaceTabNav({ spaceId, tabs, badges = {} }: SpaceTabNavProps) {
  const tr = useTranslations("components.spaces.spaceTabNav");
  const tm = useTranslations("common.spaceMenu");
  const pathname = usePathname();
  const base = `/spaces/${spaceId}`;

  // Thanh tab cuộn ngang (OGS-100): mép còn tab bị che thì mờ dần; tab đang mở luôn được cuộn vào giữa tầm nhìn.
  const navRef = useRef<HTMLElement>(null);
  const fade = useScrollFade(navRef);
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    // Chỉ cuộn ngang trong thanh tab (không dùng scrollIntoView — tránh kéo cả trang lên / xuống).
    if (nav && active) nav.scrollLeft = Math.max(0, active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2);
  }, [pathname]);

  return (
    <nav
      ref={navRef}
      aria-label={tr("cacTabCuaKhongGian")}
      data-space-tabs
      className={cn("os-no-scrollbar relative flex gap-1 overflow-x-auto rounded-lg bg-white p-1 shadow-[var(--os-shadow-card)]", fade)}
    >
      {tabs.map((tab) => {
        const href = `${base}${tab.suffix}`;
        // Tab lồng nhau (vd /a và /a/b): chỉ tab khớp dài nhất sáng.
        const matches = (suffix: string) => pathname === `${base}${suffix}` || pathname.startsWith(`${base}${suffix}/`);
        const isActive = tab.suffix === ""
          ? pathname === base || pathname === `${base}/`
          : matches(tab.suffix) && !tabs.some((t) => t.suffix.length > tab.suffix.length && t.suffix.startsWith(tab.suffix) && matches(t.suffix));
        return (
          <Link key={tab.code} href={href} aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-[14px] font-medium transition-colors md:min-h-9 md:text-[13px]",
              isActive
                ? "bg-[var(--os-soft)] font-semibold text-[var(--os-dark)] shadow-[inset_0_-2px_0_var(--os-accent)]"
                : "text-[var(--os-muted-strong)] hover:bg-[var(--os-input)] hover:text-[var(--os-ink)]",
            )}>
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
    </nav>
  );
}
