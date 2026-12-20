"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Bell,
  Briefcase,
  Building2,
  CalendarDays,
  Clock,
  House,
  ChevronUp,
  FolderKanban,
  Languages,
  LayoutDashboard,
  ClipboardList,
  ListChecks,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  Plus,
  ShoppingBag,
  UserCog,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { BrandMark, useBranding } from "@/components/branding/branding-provider";
import { useChatUnreadCounts } from "@/components/chat/realtime-chat-provider";
import { LanguageSwitch } from "@/components/i18n/language-switch";
import { MenuIcon } from "@/components/menu/menu-icon";
import { UserAvatar } from "@/components/ui/user-avatar";
import { CALENDAR_HREF, activeAppNavKey, isCalendarPage, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { activeV63NavKey, type V63TabLink } from "@/lib/app-shell/v63-nav-model";
import type { ShellNavItem, ShellNavKey } from "@/lib/app-shell/shell-nav-model";
import { OPEN_FEEDBACK_EVENT } from "@/components/feedback-widget";
import { activeMenuHref, type ResolvedMenuSection } from "@/lib/menu/menu-layout";
import { SIDEBAR_COLLAPSED_KEY, parseSidebarCollapsed } from "@/lib/app-shell/shell-ux-model";
import { OsTooltip } from "@/components/ui/os-tooltip";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Sidebar chính theo Mockup V3 (OGS-71): Việc của tôi + 01–09 (cố định thứ tự, ẩn theo quyền) / menu V6.3 theo vai trò (OGS-166).
// Theme tối giản (OGS-183): nền trắng, kẻ phải 1px, icon nét mảnh; mục đang mở nền xanh nhạt + chữ xanh đậm (--os-accent-soft /
// --os-accent-ink). Máy tính / tablet: logo nằm ở thanh trên, menu người dùng mở từ avatar ở góc phải thanh trên (HeaderUserMenu).
// Menu trên điện thoại (mode "expanded"): có logo ở đầu và avatar + tên + vai trò ở đáy.
// Menu người dùng chứa các trang cũ không nằm trong 01–09 (Calendar, Goals, Workflow,
// Quality, Agent, Users, Roles, Cài đặt…) theo đúng quyền / bố cục menu cũ (QMSDEV-14), danh sách space, Hồ sơ, Đăng xuất.
// Kênh chat + tin nhắn riêng đã chuyển vào trang 09 Chat (src/components/chat/chat-channel-nav.tsx).
// Dùng chung cho desktop (cố định 248px) và menu "Thêm" trượt trên điện thoại (src/components/mobile-nav.tsx).
// OGS-74: máy tính (≥ 1024px) thu gọn được thành cột icon 64px (nhớ trên máy — localStorage); tablet (768–1023px) luôn là cột icon.

export type { ShellNavItem };

export interface AppShellProps {
  /** Mục người xem được thấy, link đã chốt (01 / 02 → space đầu tiên). Có vai trò V6.3 → menu V6.3 theo vai trò (OGS-166). */
  navItems: ShellNavItem[];
  /** Thanh dưới V6.3 của vai trò (OGS-166); null / không có = người dùng cũ (thanh dưới cũ). */
  v63Tabs?: V63TabLink[] | null;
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

/**
 * Cách hiện sidebar: "expanded" = đầy đủ 248px (menu Thêm trên điện thoại); "auto" = tablet cột icon, máy tính đầy đủ;
 * "collapsed" = cột icon ở mọi cỡ màn (người dùng bấm thu gọn).
 */
export type SidebarMode = "expanded" | "auto" | "collapsed";

type SidebarExtra = {
  onNavigate?: () => void;
  className?: string;
  mode?: SidebarMode;
  onToggleCollapsed?: () => void;
  /** Thêm mục "Lịch" ngay sau "Việc của tôi" — menu chính trên điện thoại (OGS-113); sidebar máy tính không có. */
  showCalendar?: boolean;
};

/** Bản đọc ?view= trên URL (Việc của tôi = /calendar?view=tasks). Layout bọc Suspense, fallback là AppSidebar search="". */
export function AppSidebarLive(props: AppShellProps & SidebarExtra) {
  const search = useSearchParams()?.toString() ?? "";
  return <AppSidebar {...props} search={search} />;
}

const collapseListeners = new Set<() => void>();
function subscribeCollapsed(cb: () => void) {
  collapseListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    collapseListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function readCollapsed(): boolean {
  try {
    return parseSidebarCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY));
  } catch {
    return false;
  }
}

/** Sidebar cố định của máy tính / tablet: nhớ thu gọn trên máy này. */
export function DesktopSidebar(shell: AppShellProps) {
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const toggle = useCallback(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, readCollapsed() ? "0" : "1");
    } catch {
      // Chặn lưu (chế độ riêng tư) → bỏ qua.
    }
    collapseListeners.forEach((l) => l());
  }, []);
  const mode: SidebarMode = collapsed ? "collapsed" : "auto";
  return (
    <Suspense fallback={<AppSidebar {...shell} search="" mode={mode} onToggleCollapsed={toggle} />}>
      <AppSidebarLive {...shell} mode={mode} onToggleCollapsed={toggle} />
    </Suspense>
  );
}

/** Class theo cách hiện: phần chỉ có khi đầy đủ (chữ) / chỉ khi là cột icon. */
function modeClasses(mode: SidebarMode) {
  if (mode === "expanded") return { full: "", width: "w-[var(--os-sidebar-w)]" };
  if (mode === "collapsed") return { full: "hidden", width: "w-16" };
  return { full: "hidden lg:block", width: "w-16 lg:w-[var(--os-sidebar-w)]" };
}

const NAV_ICON: Record<ShellNavKey, LucideIcon> = {
  // Menu V6.3 (OGS-166)
  "ceo-overview": LayoutDashboard,
  home: House,
  "finance-home": Wallet,
  "people-home": UserRound,
  tasks: ListChecks,
  calendar: CalendarDays,
  attendance: Clock,
  clients: Users,
  "commercial-ops": Briefcase,
  people: UserCog,
  notifications: Bell,
  feedback: MessageSquarePlus,
  // Menu cũ (+ finance / data-hub / company-hub / chat dùng chung)
  "my-work": ListChecks,
  "all-work": ClipboardList,
  crm: Users,
  projects: FolderKanban,
  ceo: LayoutDashboard,
  commerce: ShoppingBag,
  finance: Wallet,
  hr: UserCog,
  "data-hub": Settings2,
  "company-hub": Building2,
  chat: MessageSquare,
};

/** Mục menu đang mở / không mở (theme tối giản — OGS-183). Mục cao 40px, bo 8px, chữ 14px; icon 18px nét mảnh 1.6px. */
const NAV_ITEM = "relative flex h-[var(--os-nav-item-h)] w-full items-center gap-2.5 rounded-[var(--os-radius-item)] px-2.5 text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";
const NAV_ON = "bg-os-accent-soft font-semibold text-os-accent-ink";
const NAV_OFF = "text-os-muted hover:bg-os-page hover:text-os-ink";
const NAV_STROKE = 1.6;

/** Chú thích khi rê chuột vào icon (chỉ khi đang là cột icon). */
function IconTip({ label, children, mode }: { label: string; children: React.ReactElement<Record<string, unknown>>; mode: SidebarMode }) {
  if (mode === "expanded") return children;
  return (
    <OsTooltip label={label} side="right" media={mode === "auto" ? "(max-width: 1023px)" : undefined}>
      {children}
    </OsTooltip>
  );
}

export function AppSidebar({
  navItems,
  v63Tabs,
  spaces,
  user,
  userMenu,
  canCreateSpace,
  chatUnread,
  signOutAction,
  search,
  onNavigate,
  className,
  mode = "expanded",
  onToggleCollapsed,
  showCalendar = false,
}: AppShellProps & SidebarExtra & { search: string }) {
  const t = useTranslations("components.sidebar");
  const pathname = usePathname();
  const branding = useBranding();
  const unread = useChatUnreadCounts(chatUnread);
  const totalUnread = Object.values(unread).reduce((s, n) => s + n, 0);
  // OGS-166: menu V6.3 có mục sáng theo luật riêng (Công việc / Lịch, Clients, People…); Lịch đã nằm trong menu nên không thêm mục Lịch riêng.
  const isV63 = !!v63Tabs;
  const active: ShellNavKey | null = isV63 ? activeV63NavKey(pathname, search, spaces) : activeAppNavKey(pathname, search, spaces);
  const withCalendar = showCalendar && !isV63;
  const calendarOn = withCalendar && isCalendarPage(pathname, search);
  const mc = modeClasses(mode);
  const collapsed = mode === "collapsed";

  return (
    <aside
      data-sidebar-mode={mode}
      className={cn(
        "relative flex h-full shrink-0 flex-col bg-os-surface text-os-ink transition-[width] duration-200",
        mode !== "expanded" && "border-r border-os-line",
        mc.width,
        className,
      )}
    >
      {mode === "expanded" && (
        <div className="flex items-center gap-1 px-3 pt-4">
          <Link href="/" onClick={onNavigate} aria-label={branding.appName} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg">
              <BrandMark src={branding.logoUrl} size={28} priority />
            </span>
            <span className="block min-w-0 truncate text-[15px] font-semibold leading-tight text-os-ink">{branding.appName}</span>
          </Link>
        </div>
      )}

      <nav aria-label={t("dieuHuong")} className={cn("min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin", mode === "expanded" ? "mt-5" : "mt-3")}>
        <ul className="space-y-0.5">
          {navItems.map((item, index) => {
            const on = item.key === active;
            // Menu V6.3: vạch mảnh giữa các nhóm (dấu · của Mockup).
            const divider = index > 0 && item.group !== undefined && item.group !== navItems[index - 1].group && (
              <li key={`group-${item.group}`} role="separator" aria-hidden className="mx-2 my-2 border-t border-os-line" />
            );
            const badge = item.key === "chat" && totalUnread > 0 ? totalUnread : 0;
            const Icon = NAV_ICON[item.key];
            const title = item.label; // OGS-88: chỉ hiện chữ, số mục (num) dùng nội bộ
            const calendarItem = withCalendar && item.key === "my-work" && (
              <li key="calendar">
                <Link
                  href={CALENDAR_HREF}
                  onClick={onNavigate}
                  aria-current={calendarOn ? "page" : undefined}
                  className={cn(
                    NAV_ITEM,
                    calendarOn ? NAV_ON : NAV_OFF,
                  )}
                >
                  <CalendarDays size={18} strokeWidth={NAV_STROKE} className="shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{t("lich")}</span>
                </Link>
              </li>
            );
            return [
              divider,
              <li key={item.key}>
                <IconTip label={title} mode={mode}>
                  <NavLink
                    href={item.href}
                    onClick={() => {
                      onNavigate?.();
                      // Gửi góp ý (menu V6.3): mở hộp góp ý thay vì chuyển trang.
                      if (item.action === "feedback") window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT));
                    }}
                    aria-current={on ? "page" : undefined}
                    aria-label={mode === "expanded" ? undefined : title}
                    className={cn(
                      NAV_ITEM,
                      "text-left",
                      mode === "auto" && "justify-center lg:justify-start",
                      collapsed && "justify-center",
                      on ? NAV_ON : NAV_OFF,
                    )}
                  >
                    {Icon && <Icon size={18} strokeWidth={NAV_STROKE} className="shrink-0" aria-hidden />}
                    <span className={cn("min-w-0 flex-1 truncate", mc.full)}>{title}</span>
                    {badge > 0 && (
                      <span
                        className={cn(
                          "flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white",
                          mode !== "expanded" && "absolute right-0.5 top-0.5",
                          mode === "auto" && "lg:static",
                        )}
                      >
                        {badge > 99 ? "99+" : badge}
                      </span>
                    )}
                  </NavLink>
                </IconTip>
              </li>,
              calendarItem,
            ];
          })}
        </ul>
      </nav>

      {mode === "expanded" ? (
        <UserFooter
          user={user}
          userMenu={userMenu}
          spaces={spaces}
          canCreateSpace={canCreateSpace}
          signOutAction={signOutAction}
          onNavigate={onNavigate}
        />
      ) : (
        onToggleCollapsed && (
          <div className={cn("hidden border-t border-os-line px-3 py-2 lg:flex", collapsed ? "justify-center" : "justify-end")}>
            <IconTip label={collapsed ? t("moRongMenu") : t("thuGonMenu")} mode="collapsed">
              <button
                type="button"
                onClick={onToggleCollapsed}
                aria-label={collapsed ? t("moRongMenu") : t("thuGonMenu")}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-os-muted transition-colors hover:bg-os-page hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
              >
                {collapsed ? <PanelLeftOpen size={16} strokeWidth={NAV_STROKE} aria-hidden /> : <PanelLeftClose size={16} strokeWidth={NAV_STROKE} aria-hidden />}
              </button>
            </IconTip>
          </div>
        )
      )}
    </aside>
  );
}

/** Mục menu: có link → Link; không (Gửi góp ý của menu V6.3) → nút. */
function NavLink({
  href,
  children,
  ...rest
}: { href: string | null; children: React.ReactNode; onClick: () => void; className: string } & Pick<
  React.AriaAttributes,
  "aria-current" | "aria-label"
>) {
  if (href) {
    return (
      <Link href={href} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" {...rest} aria-current={undefined} aria-haspopup="dialog">
      {children}
    </button>
  );
}

type UserMenuProps = Pick<AppShellProps, "user" | "userMenu" | "spaces" | "canCreateSpace" | "signOutAction"> & { onNavigate?: () => void };

/** Menu thả mở gắn với đường dẫn lúc mở → đổi trang là tự đóng; bấm ra ngoài / Esc đóng. */
function useUserMenuOpen() {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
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
  return { open, ref, setOpen: (v: boolean) => setOpenAt(v ? pathname : null) };
}

/** Nội dung menu người dùng: trang cũ theo quyền, space, ngôn ngữ, hồ sơ, đăng xuất. */
function UserMenuPanel({
  userMenu,
  spaces,
  canCreateSpace,
  signOutAction,
  close,
  className,
  header,
}: Omit<UserMenuProps, "user" | "onNavigate"> & { close: () => void; className?: string; header?: React.ReactNode }) {
  const t = useTranslations("components.sidebar");
  const pathname = usePathname();
  const activeHref = activeMenuHref(
    pathname,
    userMenu.flatMap((s) => s.items.filter((i) => !i.external).map((i) => i.href)),
  );
  const itemClass = (on: boolean) =>
    cn(
      "flex h-8 items-center gap-2 rounded-lg px-2 text-[12px] transition-colors",
      on ? "bg-os-accent-soft font-semibold text-os-accent-ink" : "text-slate-700 hover:bg-os-page",
    );
  return (
    <div
      role="menu"
      aria-label={t("menuNguoiDung")}
      className={cn(
        "absolute z-50 max-h-[min(70vh,560px)] overflow-y-auto rounded-xl border border-os-line bg-os-surface p-2 text-os-ink shadow-xl scrollbar-thin",
        className,
      )}
    >
      {header}
      {userMenu.map((section) => (
        <div key={section.id} className="mb-1 border-b border-os-line pb-1 last:border-b-0">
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

      <div className="mb-1 border-b border-os-line pb-1">
        <div className="flex items-center px-2 pb-1 pt-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{t("spaces")}</p>
          {canCreateSpace && (
            <Link href="/spaces/new" onClick={close} title={t("taoSpace")} aria-label={t("taoSpace")} className="ml-auto flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <Plus size={12} aria-hidden />
            </Link>
          )}
        </div>
        {spaces.map((s) => (
          <Link key={s.id} href={`/spaces/${s.id}`} onClick={close} className={itemClass(pathname.startsWith(`/spaces/${s.id}`))}>
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-os-line text-[9px] font-semibold text-os-muted">
              {s.name.charAt(0).toUpperCase()}
            </span>
            <span className="truncate">{s.name}</span>
          </Link>
        ))}
        <Link href="/spaces" onClick={close} className={itemClass(pathname === "/spaces")}>
          <MenuIcon name="layers" className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="truncate">{t("tatCaSpace")}</span>
        </Link>
      </div>

      <div className="flex h-9 items-center gap-2 px-2 text-[12px] text-slate-700">
        <Languages size={16} className="shrink-0 text-slate-400" aria-hidden />
        <span className="flex-1 truncate">{t("ngonNgu")}</span>
        <LanguageSwitch />
      </div>
      <Link href="/profile" onClick={close} className={itemClass(pathname.startsWith("/profile"))}>
        <UserRound size={16} className="shrink-0 text-slate-400" aria-hidden />
        {t("hoSoCaNhan")}
      </Link>
      <form action={signOutAction}>
        <button type="submit" className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[12px] font-medium text-os-danger hover:bg-os-page">
          <LogOut size={16} className="shrink-0" aria-hidden />
          {t("dangXuat")}
        </button>
      </form>
    </div>
  );
}

/** Đáy menu trên điện thoại: avatar + tên + vai trò, bấm mở menu người dùng (bật lên trên). */
function UserFooter({ user, onNavigate, ...menu }: UserMenuProps) {
  const { open, ref, setOpen } = useUserMenuOpen();
  const close = () => {
    setOpen(false);
    onNavigate?.();
  };
  return (
    <div ref={ref} className="relative border-t border-os-line px-3 py-3">
      {open && <UserMenuPanel {...menu} close={close} className="bottom-full left-2 right-2 mb-2" />}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
      >
        <UserAvatar name={user.name} avatarUrl={user.avatarUrl} className="h-8 w-8 shrink-0 rounded-full bg-os-primary text-[11px] font-bold text-white" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-os-ink">{user.name}</span>
          <span className="block truncate text-[11px] text-os-muted">{user.roleText}</span>
        </span>
        <ChevronUp size={14} className={cn("shrink-0 text-os-muted transition-transform", !open && "rotate-180")} aria-hidden />
      </button>
    </div>
  );
}

/** Avatar góc phải thanh trên (máy tính / tablet — theme tối giản OGS-183): bấm mở menu người dùng (thả xuống, canh phải). */
export function HeaderUserMenu(props: UserMenuProps) {
  const t = useTranslations("components.sidebar");
  const { user, onNavigate, ...menu } = props;
  const { open, ref, setOpen } = useUserMenuOpen();
  const close = () => {
    setOpen(false);
    onNavigate?.();
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("menuTaiKhoanCua", { name: user.name })}
        title={`${user.name} · ${user.roleText}`}
        className="flex h-[var(--os-avatar-h)] w-[var(--os-avatar-h)] items-center justify-center rounded-full transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
      >
        {/* Avatar tròn 40px, nền xanh nhạt (bản dựng thử CEO Overview). */}
        <UserAvatar name={user.name} avatarUrl={user.avatarUrl} className="h-[var(--os-avatar-h)] w-[var(--os-avatar-h)] shrink-0 rounded-full bg-os-accent-soft text-[13px] font-semibold text-os-accent-ink" />
      </button>
      {open && (
        <UserMenuPanel
          {...menu}
          close={close}
          className="right-0 top-[calc(100%+8px)] w-72"
          header={
            <div className="mb-1 border-b border-os-line px-2 pb-2 pt-1">
              <p className="truncate text-[13px] font-semibold text-os-ink">{user.name}</p>
              <p className="truncate text-[11px] text-os-muted">{user.roleText}</p>
            </div>
          }
        />
      )}
    </div>
  );
}
