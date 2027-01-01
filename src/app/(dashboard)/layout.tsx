import { Suspense } from "react";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { dueWaitingReminderKey, runWaitingReminder } from "@/lib/waiting/waiting-reminder";
import { claimReminderSweep, sendDueTaskReminders } from "@/lib/work-item-reminder";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { auth, signOut } from "@/lib/auth";
import { db } from "@/lib/db";
import { DesktopSidebar, type AppShellProps } from "@/components/sidebar";
import { MobileBottomNav } from "@/components/os/mobile-tab-bar";
import { KeyboardShortcuts } from "@/components/os/keyboard-shortcuts";
import { AccessDeniedNotice } from "@/components/os/access-denied-notice";
import { NetworkStatus } from "@/components/os/network-status";
import { PullToRefresh } from "@/components/os/pull-to-refresh";
import { DETAIL_SLOT_ID } from "@/lib/app-shell/shell-ux-model";
import { AppHeader } from "@/components/os/app-header";
import { getUnreadCounts } from "@/actions/chat";
import { getSpaces } from "@/actions/spaces";
import { getQuickCreateMenu } from "@/actions/quick-create";
import { isHiddenSpaceType } from "@/lib/space-types";
import { FeedbackWidget } from "@/components/feedback-widget";
import { MainContent } from "@/components/main-content";
import { roleBadgeText } from "@/components/chat/role-badge";
import { PresenceHeartbeat } from "@/components/presence-heartbeat";
import { RealtimeChatProvider } from "@/components/chat/realtime-chat-provider";
import { UserCardProvider } from "@/components/users/user-card/user-card-provider";
import { DesktopNotifier } from "@/components/notifications/desktop-notifier";
import { DesktopNotifyBanner } from "@/components/notifications/desktop-notify-banner";
import { TabTitleBadge } from "@/components/notifications/tab-title-badge";
import { ensureChatPubSub } from "@/lib/chat-pubsub";
import { loadMyMenu } from "@/lib/menu/menu-server";
import { ADMIN_ONLY_PERM, CEO_RADAR_VIEWER_PERM, GOALS_VIEWER_PERM, PRODUCTS_VIEWER_PERM, resolveMenu } from "@/lib/menu/menu-layout";
import { getTranslations } from "next-intl/server";
import { frameSpacesOf, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { FINANCE_SPACE_KEY, isFinanceSpaceKey } from "@/lib/spaces/space-frame-model";
import { canOpenFinanceTasks } from "@/lib/finance/finance-access";
import { ensureCompanyHubSeeded } from "@/lib/company-hub/hub-access";
import { loadShellNav } from "@/lib/app-shell/shell-nav-server";
import { enforceRouteGate } from "@/lib/rbac/forbidden";
import { ChatLocaleProvider } from "@/components/chat/chat-locale";
import { ParentClosePrompt } from "@/components/parent-close/parent-close-prompt";
import { getChatLocale } from "@/lib/chat/chat-locale-server";
import { UiThemeSync } from "@/components/theme/ui-theme-sync";
import { normalizeUiTheme } from "@/lib/ui-theme-model";
import { CHANGE_PASSWORD_PATH, isSessionRevoked } from "@/lib/users/password-reset-model";

// Khung app theo Mockup V3 (OGS-71) + theme tối giản (OGS-183): thanh trên trắng hết bề ngang (logo · ô tìm 44px · Tạo nhanh · chuông
// · avatar), bên dưới là sidebar cố định (src/lib/app-shell/app-nav-model.ts / v63-nav-model.ts) và vùng nội dung có breadcrumb + tiêu
// đề trang (MainContent).
// OGS-74 / UX-05 — 2 bố cục: điện thoại (< 768px) thanh trên 1 hàng + thanh đáy 5 mục + nút tạo nhanh tròn nổi; tablet (768–1023px)
// bố cục máy tính, sidebar cột icon; máy tính (≥ 1024px) sidebar thu gọn được, phím tắt (KeyboardShortcuts), báo mất mạng. Các trang cũ không thuộc 01–09
// nằm trong menu Account (ô ở đáy sidebar / avatar thanh trên — OGS-214), mục "Trang khác" — vẫn theo bố cục menu theo profile / cá nhân
// + quyền cũ (QMSDEV-14).

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  // Warm the chat LISTEN connection + triggers on first request. Idempotent.
  ensureChatPubSub().catch((err) => console.error("[chat-pubsub] warmup failed:", err));

  // Verify user still exists in DB (handles DB reset, deleted user, locked account)
  const dbUser = await db.user.findUnique({
    where: { id: session.user.id! },
    // name/avatar/role mới nhất (JWT có thể cũ); OGS-236: cờ phải đổi mật khẩu + lúc Admin đặt lại (cắt phiên cũ).
    select: { id: true, accountStatus: true, name: true, avatarUrl: true, role: true, uiTheme: true, mustChangePassword: true, passwordResetAt: true },
  });
  if (!dbUser || dbUser.accountStatus === "LOCKED" || isSessionRevoked(session.user.loginAt, dbUser.passwordResetAt)) {
    redirect("/api/force-logout");
  }
  // OGS-236: Admin / CEO vừa đặt mật khẩu tạm → chỉ vào được màn đổi mật khẩu cho tới khi đổi xong.
  if (dbUser.mustChangePassword) redirect(CHANGE_PASSWORD_PATH);

  // Nhắc "Chờ tôi" hằng ngày (lần tải trang đầu sau 08:00 VN): session + khoá đọc NGAY lúc render — trong after() không được đọc
  // cookies / headers; after() chỉ còn việc DB. Lỗi chỉ ghi log, không làm hỏng trang.
  // OGS-436: cookie còn hạn nhưng phiên đã bị CEO đăng xuất ("Unauthorized") → xoá cookie rồi về màn đăng nhập.
  const authzSession = await requireAuth().catch((err: unknown) => (err instanceof ActionError && err.message === "Unauthorized" ? "ended" : null));
  if (authzSession === "ended") redirect("/api/force-logout");
  if (!authzSession) redirect("/login");
  const reminderKey = await dueWaitingReminderKey(dbUser.id).catch(() => null);
  if (reminderKey) after(() => runWaitingReminder(authzSession, reminderKey));
  // Nhắc việc tới giờ (OGS-35): lần tải trang bất kỳ quét chung (tối đa 1 lần / phút) — lib/work-item-reminder.ts.
  if (claimReminderSweep()) after(() => sendDueTaskReminders());

  // OGS-166: mở thẳng link ngoài quyền (người có vai trò V6.3; trang tạm V6.3 với mọi người) → màn Không có quyền, HTTP 403. Chặn ở ĐÂY
  // (trước khi trả HTML) nên trang con không render, không lộ tên bản ghi. Luật: v63RouteGate (src/lib/app-shell/v63-nav-model.ts).
  await enforceRouteGate(dbUser.id);

  // Quyền theo PERMISSION (RBAC): mục built-in có `perm` chỉ hiện khi có quyền đó (admin có mọi key).
  // Company Hub (OGS-34): nạp quyền Hub lần đầu (1 lần / lần khởi động) TRƯỚC khi đọc quyền — để mục 08 hiện ngay sau phát hành.
  await ensureCompanyHubSeeded();
  const myMenu = await loadMyMenu(session.user.id!);

  // Menu "+ Tạo nhanh" (OGS-62): loại tạo được tính ở server; lỗi → nút tự hỏi lại ở trình duyệt.
  const [unreadCounts, userSpaces, quickCreate, chatLocale] = await Promise.all([
    getUnreadCounts().catch(() => ({})),
    getSpaces().catch(() => []),
    getQuickCreateMenu().catch(() => null),
    // Ngôn ngữ phần Chat mới (OGS-37) = ngôn ngữ chung của người dùng (OGS-73) cho 09 Chat + tab Chat của dự án.
    getChatLocale(),
  ]);
  // Space DISCOVERY cũ (đã ngừng — docs/discovery-removal.md) không hiện. OGS-384: `member` — Admin hệ thống thấy mọi space (getSpaces) nhưng
  // mục General chỉ hiện khi là thành viên space GEN.
  const spaces: ShellSpace[] = userSpaces
    .filter((s) => !isHiddenSpaceType(s.type))
    .map((s) => ({ id: s.id, name: s.name, type: s.type, key: s.key, member: s.members.some((m) => m.userId === session.user.id) }));
  // OGS-381: người không là thành viên space FIN (Admin / CEO…) mở việc FIN vẫn thấy khung "Báo cáo & Tài chính" → thêm space FIN vào danh
  // sách space của KHUNG (không vào menu Account, không mở thêm quyền — layout space vẫn tự chặn).
  const financeSpace = spaces.some((s) => isFinanceSpaceKey(s.key))
    ? null
    : await db.space
        .findFirst({ where: { key: { equals: FINANCE_SPACE_KEY, mode: "insensitive" } }, select: { id: true, name: true, type: true, key: true } })
        .catch(() => null);
  const frameSpaces = frameSpacesOf(spaces, financeSpace);
  // OGS-381: breadcrumb chi tiết việc FIN chỉ link tới Báo cáo & Tài chính khi người xem mở được (Staff được giao việc FIN → chữ, không link
  // — tránh trang 403). Chỉ hỏi khi khung có space FIN.
  const canOpenFinance = frameSpaces.some((s) => isFinanceSpaceKey(s.key))
    ? await canOpenFinanceTasks(dbUser.id).catch(() => false)
    : false;

  // Menu trái / thanh dưới / tab Home dựng ở máy chủ, dùng chung với GET /me (OGS-166): có vai trò V6.3 → menu theo vai trò (Mockup
  // V6.3); không có → menu cũ 01–09 như trước (app-nav-model.ts).
  const shellNav = await loadShellNav(session.user.id!, spaces);
  const permKeys = new Set<string>(shellNav.permissions);
  const isAdmin = shellNav.isAdmin;
  // Mục chỉ admin (Cài đặt giao diện — OGS-9) không có key trong catalog quyền → kiểm riêng.
  // OGS-267: mục Goals chỉ người được xem Goals (CEO có goals.view — loadShellNav tính bằng canViewGoalsUser); mục Product line tương tự
  // (CEO có products.view — canViewProductsUser). OGS-337: mục Tổng quan CEO chỉ CEO V6.3 có khoá ceo.radar (canUseCeoRadarUser).
  const canSee = (perm: string) =>
    perm === ADMIN_ONLY_PERM
      ? isAdmin
      : perm === GOALS_VIEWER_PERM
        ? shellNav.goalsViewer
        : perm === PRODUCTS_VIEWER_PERM
          ? shellNav.productsViewer
          : perm === CEO_RADAR_VIEWER_PERM
            ? shellNav.ceoRadarViewer
            : permKeys.has(perm);
  const navItems = shellNav.navItems;
  // Menu người dùng = menu cũ (bố cục profile + quyền), bỏ mục đã có trên sidebar (Nhân sự → 06, Tổng quan CEO → 03).
  // OGS-166: người có vai trò V6.3 bỏ thêm mọi trang đã có trong menu V6.3 (Lịch, Thông báo…); người dùng cũ giữ nguyên như trước.
  const sidebarHrefs = new Set(["/hr/employees", "/hr", "/ceo", "/chat"]);
  if (shellNav.v63Role) for (const i of navItems) if (i.href) sidebarHrefs.add(i.href.split("?")[0]);
  const tMenu = await getTranslations("common.menu");
  const tV63 = await getTranslations("common.v63Nav");
  const userMenu = resolveMenu(myMenu.layout, canSee, (key) => (tMenu.has(key) ? tMenu(key) : undefined))
    .map((sec) => ({ ...sec, items: sec.items.filter((it) => !sidebarHrefs.has(it.href)) }))
    .filter((sec) => sec.items.length > 0);

  async function handleSignOut() {
    "use server";
    await signOut({ redirect: true, redirectTo: "/login" });
  }

  const shell: AppShellProps = {
    navItems,
    spaces,
    frameSpaces,
    user: {
      name: dbUser.name || session.user.name || "",
      avatarUrl: dbUser.avatarUrl,
      // OGS-166: người có vai trò V6.3 hiện tên vai trò V6.3 (CEO, Commercial Manager…) thay loại tài khoản cũ.
      // OGS-329: tài khoản nhiều vai hiện mọi vai, cách nhau bằng dấu phẩy.
      roleText: shellNav.v63Roles.length ? shellNav.v63Roles.map((r) => tV63(`role.${r}`)).join(", ") : roleBadgeText(dbUser.role),
    },
    v63Tabs: shellNav.v63Tabs,
    // OGS-214: mục thêm theo vai của menu Account (CEO / Commercial Manager / People).
    v63Roles: shellNav.v63Roles,
    userMenu,
    canCreateSpace: permKeys.has("spaces.create"),
    chatUnread: unreadCounts as Record<string, number>,
    signOutAction: handleSignOut,
  };

  return (
    <RealtimeChatProvider currentUserId={session.user.id!}>
      <ChatLocaleProvider locale={chatLocale}>
      <UserCardProvider>
    {/* relative + overflow-hidden ở khung ngoài, relative ở từng vùng cuộn: phần tử absolute không có cha relative (sr-only,
        tooltip…) bám theo vùng cuộn thay vì cả trang — nếu không, document dài hơn màn hình và cuộn tới đáy lộ khoảng trống
        dưới khung (owner 2026-10-30, Công việc tuần / Roles). h-dvh: Safari iOS không tính thanh địa chỉ vào chiều cao. */}
    <div className="relative flex h-screen flex-col overflow-hidden bg-os-page supports-[height:100dvh]:h-dvh">
      <PresenceHeartbeat />
      {/* OGS-184: đăng nhập xong chuyển trang trong app (layout gốc không tải lại) → gắn theme của người dùng lên <html>. */}
      <UiThemeSync theme={normalizeUiTheme(dbUser.uiTheme)} />
      {/* OS notifications (leader tab only) + "(N)" unread prefix on the tab title. Render nothing. */}
      <DesktopNotifier currentUserId={session.user.id!} currentUserName={dbUser.name || session.user.name || null} />
      <TabTitleBadge serverUnreadCounts={unreadCounts as Record<string, number>} />
      {/* Theme tối giản (OGS-183): thanh trên trắng chạy hết bề ngang (logo trái · ô tìm giữa · Tạo nhanh, chuông, avatar phải),
          bên dưới là menu trái + vùng nội dung. */}
      <AppHeader shell={shell} quickCreate={quickCreate} />
      <div className="relative flex min-h-0 flex-1">
        {/* Sidebar cố định khi cuộn (vùng nội dung cuộn riêng) — OGS-74: máy tính 248px (OGS-183) thu gọn được thành cột icon (nhớ trên máy),
            tablet 768–1023px luôn là cột icon; điện thoại → thanh đáy 5 mục (mục "Trang chủ" mở menu đầy đủ). */}
        <div className="hidden h-full md:flex">
          <DesktopSidebar {...shell} />
        </div>
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <DesktopNotifyBanner />
          <NetworkStatus />
          {/* Hàng nội dung: <main> cuộn riêng + chỗ gắn panel chi tiết 2 cột của máy tính (SidePanel dockKey — OGS-74). */}
          <div className="relative flex min-h-0 flex-1">
            <main id="app-main" className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain">
              <PullToRefresh />
              <MainContent spaces={frameSpaces} canOpenFinance={canOpenFinance}>{children}</MainContent>
            </main>
            <div id={DETAIL_SLOT_ID} className="no-print hidden lg:contents" />
          </div>
          <MobileBottomNav shell={shell} />
          <FeedbackWidget />
          <KeyboardShortcuts />
          {/* OGS-239: hộp "Đóng luôn việc cha?" sau khi tick xong việc con cuối cùng (mọi màn dùng chung). */}
          <ParentClosePrompt />
          {/* OGS-146: gõ thẳng URL khu không có quyền → máy chủ đưa về Trang chủ kèm ?denied=… → thông báo "Không có quyền". */}
          <Suspense fallback={null}>
            <AccessDeniedNotice />
          </Suspense>
        </div>
      </div>
    </div>
      </UserCardProvider>
      </ChatLocaleProvider>
    </RealtimeChatProvider>
  );
}
