"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Menu, Search } from "lucide-react";
import { MobileNavDrawer } from "@/components/mobile-nav";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { QuickCreateButton } from "@/components/quick-create/quick-create-button";
import type { AppShellProps } from "@/components/sidebar";

// Thanh trên theo Mockup V3 (OGS-71): [☰ mobile] · Trang chủ (về Việc của tôi) · ô tìm · + Tạo nhanh · chuông.
// Ô tìm chung (OGS-62) chưa có → hiện đúng chỗ nhưng khoá, rê chuột thấy "Sắp có". Mobile: ô tìm xuống dòng, rộng hết ngang.

export function AppHeader({ shell }: { shell: AppShellProps }) {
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
        <SearchBox className="hidden w-80 md:flex" />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <QuickCreateButton />
          <NotificationBell />
        </div>
      </div>
      <div className="px-3 pb-2 md:hidden">
        <SearchBox className="flex w-full" />
      </div>
      <MobileNavDrawer open={drawerOpen} onClose={() => setOpenAt(null)} shell={shell} />
    </header>
  );
}

/** Ô tìm "Tìm khách, dự án hoặc việc" — khoá tới khi có tìm kiếm chung (OGS-62). */
function SearchBox({ className }: { className?: string }) {
  return (
    <div title="Sắp có" className={`group relative h-8 min-w-0 cursor-not-allowed items-center gap-2 rounded-md bg-[#F3F6F4] px-2.5 ${className ?? ""}`}>
      <Search size={14} className="shrink-0 text-slate-400" aria-hidden />
      <input
        type="search"
        disabled
        aria-label="Tìm khách, dự án hoặc việc (sắp có)"
        placeholder="Tìm khách, dự án hoặc việc"
        className="pointer-events-none min-w-0 flex-1 bg-transparent text-[13px] text-slate-500 placeholder:text-slate-400 focus:outline-none"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow transition-opacity group-hover:opacity-100"
      >
        Sắp có
      </span>
    </div>
  );
}
