"use client";

// Thanh đáy điện thoại (< 768px — OGS-74 / UX-05; thứ tự OGS-113): 5 mục Trang chủ · Việc của tôi · Dự án · Khách hàng · Thông báo.
// OGS-146: người không có quyền Xem Dự án & Công việc thấy "Lịch" thay "Dự án".
// "Trang chủ" (thay "Thêm") mở menu chính (sidebar 01–09 theo quyền + Lịch + hồ sơ + menu người dùng — MobileNavDrawer), không đi tới
// trang nào. Vùng bấm ≥ 44px, chừa vùng thanh home của iPhone (safe-area).
// Nằm cuối cột nội dung (không đè trang): vùng nội dung cuộn riêng phía trên.

import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Bell, CalendarDays, FolderKanban, House, ListChecks, Users, type LucideIcon } from "lucide-react";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import type { RealtimeEvent } from "@/lib/realtime-events";
import { activeAppNavKey, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { mobileTabs, type MobileTabKey } from "@/lib/app-shell/shell-ux-model";
import type { AppShellProps, ShellNavItem } from "@/components/sidebar";
import { MobileNavDrawer } from "@/components/mobile-nav";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

const ICON: Record<MobileTabKey, LucideIcon> = {
  home: House,
  "my-work": ListChecks,
  projects: FolderKanban,
  calendar: CalendarDays,
  crm: Users,
  notifications: Bell,
};

interface Props {
  navItems: readonly ShellNavItem[];
  spaces: readonly ShellSpace[];
  moreOpen: boolean;
  onMore: () => void;
}

/** Thanh đáy + menu chính của "Trang chủ" (đặt ở layout, dưới vùng nội dung). Menu mở gắn với trang lúc mở → chuyển trang là tự đóng. */
export function MobileBottomNav({ shell }: { shell: AppShellProps }) {
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const close = useCallback(() => setOpenAt(null), []);
  return (
    <>
      <MobileTabBar navItems={shell.navItems} spaces={shell.spaces} moreOpen={open} onMore={() => setOpenAt(open ? null : pathname)} />
      <MobileNavDrawer open={open} onClose={close} shell={shell} />
    </>
  );
}

export function MobileTabBar(props: Props) {
  return (
    <Suspense fallback={<TabBar {...props} search="" />}>
      <TabBarLive {...props} />
    </Suspense>
  );
}

function TabBarLive(props: Props) {
  const search = useSearchParams()?.toString() ?? "";
  return <TabBar {...props} search={search} />;
}

/**
 * Số thông báo chưa đọc — cùng nguồn với chuông: luồng realtime gửi `notification_count` ngay khi kết nối (chat/sse → sendCount)
 * và realtime-client phát lại sự kiện "sticky" này cho người nghe đến sau → thanh đáy có số ban đầu, không cần gọi thêm.
 */
function useUnreadNotifications(): number {
  const [count, setCount] = useState(0);
  const onEvent = useCallback((event: RealtimeEvent) => {
    if (event.type === "notification_count") setCount(event.count);
  }, []);
  useRealtimeEvents(onEvent);
  return count;
}

function TabBar({ navItems, spaces, moreOpen, onMore, search }: Props & { search: string }) {
  const t = useTranslations("components.os.mobileTabBar");
  const pathname = usePathname();
  const unread = useUnreadNotifications();
  const tabs = mobileTabs(navItems, activeAppNavKey(pathname, search, spaces), pathname, moreOpen, search);

  return (
    <nav
      aria-label={t("dieuHuongChinh")}
      className="no-print relative z-30 shrink-0 border-t border-[var(--os-line)] bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="flex h-[var(--os-tabbar-h)] items-stretch">
        {tabs.map((tab) => {
          const Icon = ICON[tab.key];
          const badge = tab.key === "notifications" && unread > 0 ? (unread > 99 ? "99+" : String(unread)) : null;
          const inner = (
            <>
              <span className="relative">
                <Icon size={22} strokeWidth={tab.active ? 2.4 : 2} aria-hidden />
                {badge && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white">
                    {badge}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate text-[12px] leading-tight">{t(`tabs.${tab.key}`)}</span>
              {badge && <span className="sr-only">{t("chuaDoc", { count: badge })}</span>}
            </>
          );
          const cls = cn(
            "flex h-full min-h-11 w-full flex-col items-center justify-center gap-0.5 px-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--os-accent)]",
            tab.active ? "font-semibold text-[var(--os-dark)]" : "text-[var(--os-muted-strong)] active:bg-[var(--os-input)]",
          );
          return (
            <li key={tab.key} className="relative min-w-0 flex-1">
              {tab.active && <span aria-hidden className="absolute inset-x-3 top-0 h-[3px] rounded-b bg-[var(--os-accent)]" />}
              {tab.href ? (
                <Link href={tab.href} aria-current={tab.active ? "page" : undefined} className={cls}>
                  {inner}
                </Link>
              ) : (
                <button type="button" onClick={onMore} aria-haspopup="dialog" aria-expanded={moreOpen} className={cls}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
