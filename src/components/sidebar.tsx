"use client";

import { Suspense, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Bell,
  Building2,
  CalendarDays,
  Clock,
  House,
  FolderKanban,
  LayoutDashboard,
  ClipboardList,
  ListChecks,
  MessageSquare,
  MessageSquarePlus,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  ShoppingBag,
  Target,
  UserCog,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { BrandMark, useBranding } from "@/components/branding/branding-provider";
import { useChatUnreadCounts } from "@/components/chat/realtime-chat-provider";
import { AccountCell, type AccountMenuData } from "@/components/account/account-menu";
import { CALENDAR_HREF, activeAppNavKey, isCalendarPage, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { activeV63NavKey, type V63TabLink } from "@/lib/app-shell/v63-nav-model";
import type { ShellNavItem, ShellNavKey } from "@/lib/app-shell/shell-nav-model";
import { OPEN_FEEDBACK_EVENT } from "@/components/feedback-widget";
import type { ResolvedMenuSection } from "@/lib/menu/menu-layout";
import type { V63Role } from "@/lib/rbac/v63-model";
import { SIDEBAR_COLLAPSED_KEY, parseSidebarCollapsed } from "@/lib/app-shell/shell-ux-model";
import { OsTooltip } from "@/components/ui/os-tooltip";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Sidebar chính theo Mockup V3 (OGS-71): Việc của tôi + 01–09 (cố định thứ tự, ẩn theo quyền) / menu V6.3 theo vai trò (OGS-166).
// Theme tối giản (OGS-183): nền trắng, kẻ phải 1px, icon nét mảnh; mục đang mở nền xanh nhạt + chữ xanh đậm (--os-accent-soft /
// --os-accent-ink). Máy tính / tablet: logo nằm ở thanh trên.
// OGS-214: ô Account (avatar · tên · vai trò) ở đáy menu trái mở menu Account (src/components/account/account-menu.tsx) — 7 mục chung
// + mục thêm theo vai; trang cũ không nằm trong menu (Goals, Workflow, Users, Roles, Cài đặt…, danh sách space) ở mục "Trang khác".
// Menu trên điện thoại (mode "expanded"): có logo ở đầu; Account mở dạng sheet từ nút "Tài khoản" ở đáy (mobile-nav.tsx).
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
  /** Vai trò V6.3 (null = người dùng cũ) — mục thêm của menu Account (OGS-214). */
  v63Role: V63Role | null;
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
  people: UserCog,
  // OGS-226 v2 (menu Sales & Operation) — Vận hành thương mại dùng chung icon "commerce" của menu cũ.
  goals: Target,
  products: Package,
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

/** Dữ liệu menu Account (OGS-214) từ props khung app. */
export function accountDataOf(shell: AppShellProps): AccountMenuData {
  return {
    user: shell.user,
    v63Role: shell.v63Role,
    userMenu: shell.userMenu,
    spaces: shell.spaces,
    canCreateSpace: shell.canCreateSpace,
    signOutAction: shell.signOutAction,
  };
}

export function AppSidebar({
  search,
  onNavigate,
  className,
  mode = "expanded",
  onToggleCollapsed,
  showCalendar = false,
  ...shell
}: AppShellProps & SidebarExtra & { search: string }) {
  const { navItems, v63Tabs, spaces, chatUnread } = shell;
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

      {/* OGS-214: ô Account ở đáy menu trái (máy tính / tablet). Menu trên điện thoại (expanded) mở Account dạng sheet bằng nút
          "Tài khoản" ở đáy (MobileNavDrawer) nên không có ô này. */}
      {mode !== "expanded" && <AccountCell data={accountDataOf(shell)} layout={collapsed ? "icon" : "auto"} />}
      {mode !== "expanded" && onToggleCollapsed && (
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
