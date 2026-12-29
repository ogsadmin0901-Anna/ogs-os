"use client";

import { Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronDown, Search } from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { QuickCreateButton } from "@/components/quick-create/quick-create-button";
import { GlobalSearch } from "@/components/os/global-search";
import { OPEN_SEARCH_EVENT } from "@/components/os/shell-events";
import { BrandMark, useBranding } from "@/components/branding/branding-provider";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { bannerFor, isClientsSpace, spaceIdOfPath } from "@/lib/app-shell/app-nav-model";
import { SpaceChip, spaceSwitchFor } from "@/components/os/route-banner";
import { accountDataOf, type AppShellProps } from "@/components/sidebar";
import { isClientsAreaPath } from "@/lib/crm/clients-screen-model";
import { spaceFrameOf } from "@/lib/spaces/space-frame-model";
import { AccountAvatarButton } from "@/components/account/account-menu";
import type { QuickCreateMenu } from "@/lib/quick-create/quick-create-menu-model";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Thanh trên (OGS-71 · OGS-62 · OGS-74 / UX-05 · theme tối giản OGS-183).
// Máy tính / tablet (≥ 768px): nền trắng, cao 64px, lề ngang 24px — logo (về Trang chủ) bên trái · ô Search cao 44px (rộng tối đa 560px, nền xám nhạt, viền 1px, bo 10px) ở giữa, gợi ý "Ctrl K" (mở ô tìm
// có sẵn — GlobalSearch) · bên phải nút Tạo nhanh màu xanh (cao 44px, bo 10px), chuông 44×44, avatar tròn 40px (menu người dùng). Bảng phím tắt vẫn mở bằng phím "?".
// Điện thoại (< 768px): 1 hàng gọn — logo + tên app / tên space (tiêu đề trang 26px ở đầu vùng nội dung) · nút tìm (mở ô tìm full màn) · avatar
// (menu Account dạng sheet — OGS-214). Không còn nút ☰ (menu đầy đủ ở mục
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

  const { appName, logoUrl } = useBranding();
  return (
    // Màu thanh trên đi qua token --os-topbar-* (OGS-184): Sáng / Tối = nền thẻ; theme "Thanh trên xanh" = nền màu chủ đạo, chữ trắng.
    <header className="shrink-0 border-b border-os-topbar-line bg-os-topbar pt-[env(safe-area-inset-top)] md:pt-0">
      <div className="flex h-14 items-center gap-1 pl-4 pr-1 md:h-[var(--os-header-h)] md:gap-4 md:px-[var(--os-header-px)]">
        <Suspense fallback={<MobileTitle shell={shell} search="" />}>
          <MobileTitleLive shell={shell} />
        </Suspense>
        {/* Logo: rộng bằng menu trái trên máy tính để ô tìm thẳng hàng vùng nội dung; tablet chỉ còn icon. */}
        <Link
          href="/"
          aria-label={appName}
          className="hidden shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 md:flex lg:w-[calc(var(--os-sidebar-w)-var(--os-header-px)-1rem)]"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg">
            <BrandMark src={logoUrl} size={28} priority />
          </span>
          <span className="hidden min-w-0 truncate text-[15px] font-semibold text-os-topbar-ink lg:block">{appName}</span>
        </Link>
        <div className="hidden min-w-0 flex-1 justify-center md:flex">
          <GlobalSearch className="flex h-[var(--os-search-h)] w-full max-w-[var(--os-search-max)]" listenShortcut shortcutHint />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0 md:gap-2">
          <button type="button" onClick={() => setSearchAt(pathname)} aria-label={t("timKiem")} aria-haspopup="dialog" className="os-icon-btn text-os-topbar-muted md:hidden">
            <Search size={20} strokeWidth={1.75} aria-hidden />
          </button>
          <QuickCreateButton initialMenu={quickCreate} />
          <div className="hidden md:block">
            <NotificationBell />
          </div>
          {/* OGS-214: avatar mở menu Account — điện thoại dạng sheet từ dưới lên, máy tính / tablet thả xuống (cùng menu với ô Account ở
              đáy menu trái). Không còn nút VI | EN trên thanh trên: Ngôn ngữ nằm trong menu Account. */}
          <AccountAvatarButton data={accountDataOf(shell)} />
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
 * Đầu thanh trên điện thoại. Theme tối giản (OGS-183, bản dựng thử): tiêu đề trang 26px nằm ở đầu vùng nội dung (PageBanner) nên thanh
 * trên không lặp tiêu đề — chỉ có logo (về Trang chủ) + tên app; trang trong 1 space (OGS-100) thì thay tên app bằng tên space, người
 * có ≥ 2 space cùng loại bấm vào tên để đổi space.
 */
function MobileTitle({ shell, search }: { shell: AppShellProps; search: string }) {
  const pathname = usePathname();
  const { appName, logoUrl } = useBranding();
  const tNav = useTranslations("common.nav");
  // OGS-381: khung nhận theo frameSpaces (có cả space FIN khi người xem không là thành viên).
  const spaces = shell.frameSpaces ?? shell.spaces;
  const { key } = bannerFor(pathname, search, spaces, appName, tNav);
  const sw = spaceSwitchFor(pathname, key, spaces);
  const spaceId = spaceIdOfPath(pathname);
  // OGS-256: khu Khách hàng luôn mở space Clients (không đổi space ở đây) → thanh trên ghi tên mục "Khách hàng", cùng chữ với tiêu đề trang.
  // OGS-262: mọi trang khác của space Clients thuộc mục Khách hàng (vd chi tiết việc TASK-…) cũng ghi "Khách hàng", không ghi tên space
  // "Clients". Chỉ đúng space mã CRM (G2) — space loại CRM khác và space khác giữ tên space như cũ.
  const currentSpace = spaceId ? spaces.find((s) => s.id === spaceId) : undefined;
  // OGS-381: space FIN nằm trong khung Báo cáo & Tài chính → thanh trên ghi tên mục, không ghi tên space "Finance".
  const finance = spaceFrameOf(currentSpace) === "finance";
  const spaceName = finance
    ? tNav("label.finance")
    : isClientsAreaPath(pathname) || isClientsSpace(currentSpace)
      ? tNav("label.crm")
      : (sw?.current.name ?? currentSpace?.name);
  const nameClass = "block min-w-0 truncate text-[15px] font-semibold leading-tight text-os-topbar-ink";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 md:hidden">
      <Link href="/" aria-label={appName} className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg">
        <BrandMark src={logoUrl} size={28} />
      </Link>
      {spaceName && sw && sw.choices.length >= 2 ? (
        <SpaceChip
          {...sw}
          className="min-w-0 flex-1"
          triggerClassName="flex min-h-11 w-full min-w-0 items-center gap-1 rounded-md text-left"
          trigger={
            <>
              <span data-mobile-space-name className={nameClass}>
                {spaceName}
              </span>
              <ChevronDown size={14} className="shrink-0 text-os-topbar-muted" aria-hidden />
            </>
          }
        />
      ) : (
        <span data-mobile-space-name={spaceName ? "" : undefined} className={cn(nameClass, "flex-1")}>
          {spaceName ?? appName}
        </span>
      )}
    </div>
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
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-os-line pl-1 pr-3">
        <button type="button" onClick={onClose} aria-label={t("dongTimKiem")} className="os-icon-btn">
          <ArrowLeft size={20} aria-hidden />
        </button>
        <GlobalSearch className="flex h-10 flex-1" autoFocus />
      </div>
      <p className="px-4 pt-4 text-[14px] text-os-muted">{t("goTenHoacMa")}</p>
    </div>,
    document.body,
  );
}
