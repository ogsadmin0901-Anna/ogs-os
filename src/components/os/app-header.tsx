"use client";

import { Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronDown, Home, Keyboard, Search } from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { QuickCreateButton } from "@/components/quick-create/quick-create-button";
import { GlobalSearch } from "@/components/os/global-search";
import { OPEN_SEARCH_EVENT, OPEN_SHORTCUTS_EVENT, fireShellEvent } from "@/components/os/shell-events";
import { useBranding } from "@/components/branding/branding-provider";
import { OsTooltip } from "@/components/ui/os-tooltip";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { bannerFor, spaceIdOfPath } from "@/lib/app-shell/app-nav-model";
import { SpaceChip, spaceSwitchFor } from "@/components/os/route-banner";
import type { AppShellProps } from "@/components/sidebar";
import type { QuickCreateMenu } from "@/lib/quick-create/quick-create-menu-model";
import { useTranslations } from "next-intl";

// Thanh trên (OGS-71 · OGS-62 · OGS-74 / UX-05).
// Máy tính / tablet (≥ 768px): Trang chủ (về Việc của tôi) · ô tìm · [bảng phím tắt] · + Tạo nhanh · chuông — như OGS-71.
// Điện thoại (< 768px): 1 hàng gọn — tiêu đề trang · nút tìm (mở ô tìm full màn). Không còn nút ☰ (menu đầy đủ ở mục
// "Thêm" của thanh đáy — MobileTabBar); "+ Tạo nhanh" thành nút tròn nổi góc phải dưới (QuickCreateButton tự đổi kiểu theo cỡ màn).
// Không có chuông (OGS-137 / UX-17): thông báo + số chưa đọc nằm ở mục "Thông báo" của thanh đáy. Chuông chỉ ẩn bằng CSS, vẫn gắn
// trong trang để không đổi hành vi trên máy tính.

export function AppHeader({ shell, quickCreate = null }: { shell: AppShellProps; quickCreate?: QuickCreateMenu | null }) {
  const t = useTranslations("components.os.appHeader");
  const pathname = usePathname();
  // Ô tìm full màn (điện thoại) gắn với trang lúc mở → chọn kết quả / chuyển trang là tự đóng.
  const [searchAt, setSearchAt] = useState<string | null>(null);
  const searchOpen = searchAt === pathname;

  // Phím "/" hoặc Ctrl/Cmd+K khi màn hẹp (bàn phím rời trên tablet / điện thoại) → mở ô tìm full màn.
  useEffect(() => {
    const onOpen = () => {
      if (window.matchMedia("(max-width: 767px)").matches) setSearchAt(pathname);
    };
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
  }, [pathname]);

  return (
    <header className="shrink-0 border-b border-[#E5EAE6] bg-white pt-[env(safe-area-inset-top)] md:pt-0">
      <div className="flex h-14 items-center gap-1 pl-4 pr-1 md:gap-3 md:px-6">
        <Suspense fallback={<MobileTitle shell={shell} search="" />}>
          <MobileTitleLive shell={shell} />
        </Suspense>
        <Link
          href="/"
          className="hidden h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#E5EAE6] px-2.5 text-[13px] font-semibold text-[#1E3A2B] transition-colors hover:bg-[#F3F6F4] md:inline-flex"
        >
          <Home size={14} aria-hidden />
          {t("trangChu")}
        </Link>
        <GlobalSearch className="hidden w-80 md:flex" listenShortcut />
        <div className="ml-auto flex shrink-0 items-center gap-1 md:gap-2">
          <button type="button" onClick={() => setSearchAt(pathname)} aria-label={t("timKiem")} aria-haspopup="dialog" className="os-icon-btn md:hidden">
            <Search size={20} aria-hidden />
          </button>
          <OsTooltip label={t("phimTatHint")} side="bottom">
            <button type="button" onClick={() => fireShellEvent(OPEN_SHORTCUTS_EVENT)} aria-label={t("phimTat")} className="os-icon-btn hidden !h-8 !w-8 lg:inline-flex">
              <Keyboard size={16} aria-hidden />
            </button>
          </OsTooltip>
          <QuickCreateButton initialMenu={quickCreate} />
          <div className="hidden md:block">
            <NotificationBell />
          </div>
        </div>
      </div>
      {searchOpen && <MobileSearch onClose={() => setSearchAt(null)} />}
    </header>
  );
}

function MobileTitleLive({ shell }: { shell: AppShellProps }) {
  const search = useSearchParams()?.toString() ?? "";
  return <MobileTitle shell={shell} search={search} />;
}

/**
 * Tiêu đề trang trên thanh trên điện thoại ("Khách hàng & CRM", "Thông báo"…). Trang trong 1 space (OGS-100): dòng dưới là tên space
 * (thay cho banner + tiêu đề tên space đã bỏ); người có ≥ 2 space cùng loại bấm cả khối để đổi space.
 */
function MobileTitle({ shell, search }: { shell: AppShellProps; search: string }) {
  const pathname = usePathname();
  const { appName } = useBranding();
  const tNav = useTranslations("common.nav");
  const { title, key } = bannerFor(pathname, search, shell.spaces, appName, tNav);
  const sw = spaceSwitchFor(pathname, key, shell.spaces);
  const spaceId = spaceIdOfPath(pathname);
  const rawName = sw?.current.name ?? (spaceId ? shell.spaces.find((s) => s.id === spaceId)?.name : undefined);
  // Tên space trùng tiêu đề trang → không lặp lại.
  const spaceName = rawName && rawName.trim().toLowerCase() !== title.trim().toLowerCase() ? rawName : undefined;
  const heading = <span className="block truncate text-[17px] font-bold leading-tight text-[var(--os-ink)]">{title}</span>;
  if (!spaceName) return <p className="min-w-0 flex-1 md:hidden">{heading}</p>;
  const sub = (chevron: boolean) => (
    <span data-mobile-space-name className="mt-0.5 flex min-w-0 items-center gap-1 text-[12px] font-medium leading-tight text-[var(--os-muted-strong)]">
      <span className="truncate">{spaceName}</span>
      {chevron && <ChevronDown size={13} className="shrink-0" aria-hidden />}
    </span>
  );
  if (sw && sw.choices.length >= 2) {
    return (
      <SpaceChip
        {...sw}
        className="min-w-0 flex-1 md:hidden"
        triggerClassName="flex min-h-11 w-full min-w-0 flex-col items-start justify-center rounded-md text-left"
        trigger={
          <>
            {heading}
            {sub(true)}
          </>
        }
      />
    );
  }
  return (
    <p className="flex min-w-0 flex-1 flex-col md:hidden">
      {heading}
      {sub(false)}
    </p>
  );
}

/** Ô tìm full màn (điện thoại): gợi ý hiện ngay dưới ô; ← / Esc đóng. */
function MobileSearch({ onClose }: { onClose: () => void }) {
  const t = useTranslations("components.os.appHeader");
  const ref = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="true" aria-label={t("timKiem")} className="fixed inset-0 z-[65] flex flex-col bg-white pt-[env(safe-area-inset-top)] md:hidden">
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-[#E5EAE6] pl-1 pr-3">
        <button type="button" onClick={onClose} aria-label={t("dongTimKiem")} className="os-icon-btn">
          <ArrowLeft size={20} aria-hidden />
        </button>
        <GlobalSearch className="flex h-10 flex-1" autoFocus />
      </div>
      <p className="px-4 pt-4 text-[14px] text-[var(--os-muted-strong)]">{t("goTenHoacMa")}</p>
    </div>,
    document.body,
  );
}
