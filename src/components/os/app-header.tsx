"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Menu } from "lucide-react";
import { MobileNavDrawer } from "@/components/mobile-nav";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { QuickCreateButton } from "@/components/quick-create/quick-create-button";
import { GlobalSearch } from "@/components/os/global-search";
import type { AppShellProps } from "@/components/sidebar";
import type { QuickCreateMenu } from "@/lib/quick-create/quick-create-menu-model";

// Thanh trên theo Mockup V3 (OGS-71): [☰ mobile] · Trang chủ (về Việc của tôi) · ô tìm · + Tạo nhanh · chuông.
// Ô tìm chung + menu "+ Tạo nhanh" Khách / Deal / Task theo quyền (OGS-62). Mobile: ô tìm xuống dòng, rộng hết ngang; + Tạo nhanh
// và chuông giữ trên dòng đầu.

export function AppHeader({ shell, quickCreate = null }: { shell: AppShellProps; quickCreate?: QuickCreateMenu | null }) {
  const pathname = usePathname();
  // Menu ☰ mở gắn với trang lúc mở → chuyển trang là tự đóng.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const drawerOpen = openAt === pathname;

  return (
    <header className="shrink-0 border-b border-[#E5EAE6] bg-white">
      <div className="flex h-14 items-center gap-2 px-3 md:gap-3 md:px-6">
        <button
          type="button"
          onClick={() => setOpenAt(pathname)}
          aria-label="Mở menu"
          aria-expanded={drawerOpen}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E5EAE6] text-slate-700 hover:bg-slate-50 md:hidden"
        >
          <Menu size={18} aria-hidden />
        </button>
        <Link
          href="/"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#E5EAE6] px-2.5 text-[13px] font-semibold text-[#1E3A2B] transition-colors hover:bg-[#F3F6F4]"
        >
          <Home size={14} aria-hidden />
          Trang chủ
        </Link>
        <GlobalSearch className="hidden w-80 md:flex" />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <QuickCreateButton initialMenu={quickCreate} />
          <NotificationBell />
        </div>
      </div>
      <div className="px-3 pb-2 md:hidden">
        <GlobalSearch className="flex w-full" />
      </div>
      <MobileNavDrawer open={drawerOpen} onClose={() => setOpenAt(null)} shell={shell} />
    </header>
  );
}
