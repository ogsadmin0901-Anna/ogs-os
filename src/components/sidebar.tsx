"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronUp, LogOut, Plus, UserRound } from "lucide-react";
import { BrandMark, useBranding } from "@/components/branding/branding-provider";
import { useChatUnreadCounts } from "@/components/chat/realtime-chat-provider";
import { MenuIcon } from "@/components/menu/menu-icon";
import { UserAvatar } from "@/components/ui/user-avatar";
import { activeAppNavKey, type AppNavKey, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { activeMenuHref, type ResolvedMenuSection } from "@/lib/menu/menu-layout";
import { cn } from "@/lib/utils";

// Sidebar chính theo Mockup V3 (OGS-71): logo + "ĐIỀU HƯỚNG" + Việc của tôi + 01–09 (cố định thứ tự, ẩn theo quyền), đáy là
// avatar + tên + vai trò. Bấm avatar → menu người dùng chứa các trang cũ không nằm trong 01–09 (Calendar, Goals, Workflow,
// Quality, Agent, Users, Roles, Cài đặt…) theo đúng quyền / bố cục menu cũ (QMSDEV-14), danh sách space, Hồ sơ, Đăng xuất.
// Kênh chat + tin nhắn riêng đã chuyển vào trang 09 Chat (src/components/chat/chat-channel-nav.tsx).
// Dùng chung cho desktop (cố định 240px) và menu ☰ trượt trên mobile (src/components/mobile-nav.tsx).

export interface ShellNavItem {
  key: AppNavKey;
  num: string | null;
  label: string;
  href: string;
}

export interface AppShellProps {
  /** Mục người xem được thấy, link đã chốt (01 / 02 → space đầu tiên). */
  navItems: ShellNavItem[];
  /** Space người xem có (thứ tự danh sách space) — biết trang space thuộc 01 hay 02, liệt kê ở menu người dùng. */
  spaces: ShellSpace[];
  user: { name: string; avatarUrl: string | null; roleText: string };
  /** Trang cũ (menu theo profile + quyền, đã bỏ mục có trong 01–09). */
  userMenu: ResolvedMenuSection[];
  canCreateSpace: boolean;
  /** Số tin chưa đọc lúc tải trang (cộng dồn realtime) — huy hiệu ở 09 Chat. */
  chatUnread: Record<string, number>;
  signOutAction: () => Promise<void>;
}

/** Bản đọc ?view= trên URL (Việc của tôi = /calendar?view=tasks). Layout bọc Suspense, fallback là AppSidebar search="". */
export function AppSidebarLive(props: AppShellProps & { onNavigate?: () => void; className?: string }) {
  const search = useSearchParams()?.toString() ?? "";
  return <AppSidebar {...props} search={search} />;
}

export function AppSidebar({
  navItems,
  spaces,
  user,
  userMenu,
  canCreateSpace,
  chatUnread,
  signOutAction,
  search,
  onNavigate,
  className,
}: AppShellProps & { search: string; onNavigate?: () => void; className?: string }) {
  const pathname = usePathname();
  const branding = useBranding();
  const unread = useChatUnreadCounts(chatUnread);
  const totalUnread = Object.values(unread).reduce((s, n) => s + n, 0);
  const active = activeAppNavKey(pathname, search, spaces);

  return (
    <aside className={cn("relative flex h-full w-60 shrink-0 flex-col bg-[#1E3A2B] text-white", className)}>
      <Link href="/" onClick={onNavigate} className="flex items-center gap-2.5 px-4 pt-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
          <BrandMark src={branding.logoUrl} size={26} priority />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-bold leading-tight text-white">{branding.appName}</span>
          <span className="block truncate text-[11px] leading-tight text-white/60">Không gian làm việc</span>
        </span>
      </Link>

      <nav aria-label="Điều hướng" className="mt-6 min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin">
        <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">Điều hướng</p>
        <ul className="space-y-1">
          {navItems.map((item) => {
            const on = item.key === active;
            const badge = item.key === "chat" && totalUnread > 0 ? totalUnread : 0;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "relative flex h-8 items-center gap-2 rounded-md pl-5 pr-2 text-[13px] transition-colors",
                    on ? "bg-[#2F5A3F] font-semibold text-white" : "text-white/70 hover:bg-white/5 hover:text-white",
                  )}
                >
                  {on && <span aria-hidden className="absolute left-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-white" />}
                  <span className="min-w-0 flex-1 truncate">
                    {item.num ? `${item.num} ${item.label}` : item.label}
                  </span>
                  {badge > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <UserFooter
        user={user}
        userMenu={userMenu}
        spaces={spaces}
        canCreateSpace={canCreateSpace}
        signOutAction={signOutAction}
        onNavigate={onNavigate}
      />
    </aside>
  );
}

function UserFooter({
  user,
  userMenu,
  spaces,
  canCreateSpace,
  signOutAction,
  onNavigate,
}: Pick<AppShellProps, "user" | "userMenu" | "spaces" | "canCreateSpace" | "signOutAction"> & { onNavigate?: () => void }) {
  const pathname = usePathname();
  // Menu mở gắn với đường dẫn lúc mở → đổi trang là tự đóng.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const setOpen = (v: boolean) => setOpenAt(v ? pathname : null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenAt(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenAt(null);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    onNavigate?.();
  };
  const activeHref = activeMenuHref(
    pathname,
    userMenu.flatMap((s) => s.items.filter((i) => !i.external).map((i) => i.href)),
  );
  const itemClass = (on: boolean) =>
    cn(
      "flex h-8 items-center gap-2 rounded-md px-2 text-[12px] transition-colors",
      on ? "bg-[#E8F0EA] font-semibold text-[#1E3A2B]" : "text-slate-700 hover:bg-slate-50",
    );

  return (
    <div ref={ref} className="relative border-t border-white/10 px-3 py-3">
      {open && (
        <div
          role="menu"
          aria-label="Menu người dùng"
          className="absolute bottom-full left-2 right-2 z-50 mb-2 max-h-[min(70vh,560px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 text-slate-800 shadow-xl scrollbar-thin"
        >
          {userMenu.map((section) => (
            <div key={section.id} className="mb-1 border-b border-slate-100 pb-1 last:border-b-0">
              {section.label && <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{section.label}</p>}
              {section.items.map((it) =>
                it.external ? (
                  <a key={it.id} href={it.href} target={it.newTab ? "_blank" : undefined} rel="noopener noreferrer" onClick={close} className={itemClass(false)}>
                    <MenuIcon name={it.icon} className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate">{it.label}</span>
                  </a>
                ) : (
                  <Link
                    key={it.id}
                    href={it.href}
                    target={it.newTab ? "_blank" : undefined}
                    onClick={close}
                    className={itemClass(activeHref === it.href)}
                  >
                    <MenuIcon name={it.icon} className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate">{it.label}</span>
                  </Link>
                ),
              )}
            </div>
          ))}

          <div className="mb-1 border-b border-slate-100 pb-1">
            <div className="flex items-center px-2 pb-1 pt-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Spaces</p>
              {canCreateSpace && (
                <Link href="/spaces/new" onClick={close} title="Tạo space" aria-label="Tạo space" className="ml-auto flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                  <Plus size={12} aria-hidden />
                </Link>
              )}
            </div>
            {spaces.map((s) => (
              <Link key={s.id} href={`/spaces/${s.id}`} onClick={close} className={itemClass(pathname.startsWith(`/spaces/${s.id}`))}>
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#1E3A2B] text-[9px] font-bold text-white">
                  {s.name.charAt(0).toUpperCase()}
                </span>
                <span className="truncate">{s.name}</span>
              </Link>
            ))}
            <Link href="/spaces" onClick={close} className={itemClass(pathname === "/spaces")}>
              <MenuIcon name="layers" className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="truncate">Tất cả space</span>
            </Link>
          </div>

          <Link href="/profile" onClick={close} className={itemClass(pathname.startsWith("/profile"))}>
            <UserRound size={16} className="shrink-0 text-slate-400" aria-hidden />
            Hồ sơ cá nhân
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] font-medium text-red-600 hover:bg-red-50">
              <LogOut size={16} className="shrink-0" aria-hidden />
              Đăng xuất
            </button>
          </form>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-white/5"
      >
        <UserAvatar
          name={user.name}
          avatarUrl={user.avatarUrl}
          className="h-7 w-7 rounded-full bg-[#377301] text-[10px] font-bold text-white"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-white">{user.name}</span>
          <span className="block truncate text-[11px] text-white/60">{user.roleText}</span>
        </span>
        <ChevronUp size={14} className={cn("shrink-0 text-white/60 transition-transform", !open && "rotate-180")} aria-hidden />
      </button>
    </div>
  );
}
