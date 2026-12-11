import { Suspense } from "react";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { dueWaitingReminderKey, runWaitingReminder } from "@/lib/waiting/waiting-reminder";
import { claimReminderSweep, sendDueTaskReminders } from "@/lib/work-item-reminder";
import { requireAuth } from "@/lib/require-auth";
import { auth, signOut } from "@/lib/auth";
import { db } from "@/lib/db";
import { getMyPermissionKeys, isAdminUser } from "@/lib/rbac/can";
import { DATA_HUB_VIEW_PERMISSION, HR_VIEW_PERMISSION } from "@/lib/rbac/project-gate-model";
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
import { spaceEntryHref, visibleAppNav, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { ensureCompanyHubSeeded, hubViewerOf } from "@/lib/company-hub/hub-access";
import { PresenceHeartbeat } from "@/components/presence-heartbeat";
import { RealtimeChatProvider } from "@/components/chat/realtime-chat-provider";
import { UserCardProvider } from "@/components/users/user-card/user-card-provider";
import { DesktopNotifier } from "@/components/notifications/desktop-notifier";
import { DesktopNotifyBanner } from "@/components/notifications/desktop-notify-banner";
import { TabTitleBadge } from "@/components/notifications/tab-title-badge";
import { ensureChatPubSub } from "@/lib/chat-pubsub";
import { loadMyMenu } from "@/lib/menu/menu-server";
import { ADMIN_ONLY_PERM, resolveMenu } from "@/lib/menu/menu-layout";
import { getTranslations } from "next-intl/server";
import { ChatLocaleProvider } from "@/components/chat/chat-locale";
import { getChatLocale } from "@/lib/chat/chat-locale-server";

// Khung app theo Mockup V3 (OGS-71): sidebar cố định "Việc của tôi" + 01–09 (src/lib/app-shell/app-nav-model.ts), thanh trên
// (Trang chủ · ô tìm · + Tạo nhanh · chuông), vùng nội dung có breadcrumb + banner (MainContent).
// OGS-74 / UX-05 — 2 bố cục: điện thoại (< 768px) thanh trên 1 hàng + thanh đáy 5 mục + nút tạo nhanh tròn nổi; tablet (768–1023px)
// bố cục máy tính, sidebar cột icon; máy tính (≥ 1024px) sidebar thu gọn được, phím tắt (KeyboardShortcuts), báo mất mạng. Các trang cũ không thuộc 01–09
// nằm trong menu người dùng (bấm avatar ở đáy sidebar) — vẫn theo bố cục menu theo profile / cá nhân + quyền cũ (QMSDEV-14).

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
    select: { id: true, locked: true, name: true, avatarUrl: true, role: true }, // name/avatar/role mới nhất (JWT có thể cũ)
  });
  if (!dbUser || dbUser.locked) {
    redirect("/api/force-logout");
  }

  // Nhắc "Chờ tôi" hằng ngày (lần tải trang đầu sau 08:00 VN): session + khoá đọc NGAY lúc render — trong after() không được đọc
  // cookies / headers; after() chỉ còn việc DB. Lỗi chỉ ghi log, không làm hỏng trang.
  const authzSession = await requireAuth().catch(() => null);
  if (!authzSession) redirect("/login");
  const reminderKey = await dueWaitingReminderKey(dbUser.id).catch(() => null);
  if (reminderKey) after(() => runWaitingReminder(authzSession, reminderKey));
  // Nhắc việc tới giờ (OGS-35): lần tải trang bất kỳ quét chung (tối đa 1 lần / phút) — lib/work-item-reminder.ts.
  if (claimReminderSweep()) after(() => sendDueTaskReminders());

  // Quyền theo PERMISSION (RBAC): mục built-in có `perm` chỉ hiện khi có quyền đó (admin có mọi key).
  // Company Hub (OGS-34): nạp quyền Hub lần đầu (1 lần / lần khởi động) TRƯỚC khi đọc quyền — để mục 08 hiện ngay sau phát hành.
  await ensureCompanyHubSeeded();
  const [permKeyList, isAdmin, hubViewer] = await Promise.all([
    getMyPermissionKeys(session.user.id!),
    isAdminUser(session.user.id!),
    hubViewerOf(session.user.id!),
  ]);
  const permKeys = new Set<string>(permKeyList);
  // Mục chỉ admin (Cài đặt giao diện — OGS-9) không có key trong catalog quyền → kiểm riêng.
  const canSee = (perm: string) => (perm === ADMIN_ONLY_PERM ? isAdmin : permKeys.has(perm));
  const myMenu = await loadMyMenu(session.user.id!);

  // Menu "+ Tạo nhanh" (OGS-62): loại tạo được tính ở server; lỗi → nút tự hỏi lại ở trình duyệt.
  const [unreadCounts, userSpaces, quickCreate, chatLocale] = await Promise.all([
    getUnreadCounts().catch(() => ({})),
    getSpaces().catch(() => []),
    getQuickCreateMenu().catch(() => null),
    // Ngôn ngữ phần Chat mới (OGS-37) = ngôn ngữ chung của người dùng (OGS-73) cho 09 Chat + tab Chat của dự án.
    getChatLocale(),
  ]);
  // Space DISCOVERY cũ (đã ngừng — docs/discovery-removal.md) không hiện.
  const spaces: ShellSpace[] = userSpaces.filter((s) => !isHiddenSpaceType(s.type)).map((s) => ({ id: s.id, name: s.name, type: s.type }));

  // 05 Báo cáo & Tài chính: quyền hệ thống "finance.view" (finance.manage có luôn quyền Xem) — OGS-69; admin có qua bypass.
  // 03 theo "ceo.view" (OGS-36).
  const financeView = permKeys.has("finance.view") || permKeys.has("finance.manage");
  // 04 Commerce Operations: "commerce.view" (commerce.manage có luôn quyền Xem) — OGS-80 / OGS-81.
  const commerceView = permKeys.has("commerce.view") || permKeys.has("commerce.manage");
  const tNav = await getTranslations("common.nav");
  // 08 Company Hub theo "companyHub.view" (OGS-34) — tài khoản hệ thống (bot / duyệt app) không thấy.
  const navItems = visibleAppNav({
    ceoView: permKeys.has("ceo.view"),
    financeView,
    commerceView,
    companyHubView: hubViewer.canView,
    // OGS-141: "Tất cả việc" — Admin hệ thống (có mọi key) hoặc vai trò có quyền "Xem tất cả việc" (cùng luật canViewAllWorkItems).
    allWorkView: permKeys.has("work_items.view_all"),
    // OGS-146: 02 Dự án & Công việc / 07 Data Hub theo quyền (Admin có mọi key; bot không bị chặn — cùng luật canViewProjectArea).
    projectsView: authzSession.user.blockedSpaceTypes.length === 0,
    dataHubView: permKeys.has(DATA_HUB_VIEW_PERMISSION),
    // 06 Nhân sự & Phân quyền: "hr.view" hoặc "hr.manage" (cùng luật canViewHrArea). Hồ sơ của mình vẫn ở menu tên (/profile).
    hrView: permKeys.has(HR_VIEW_PERMISSION) || permKeys.has("hr.manage"),
  }).map((i) => ({
    key: i.key,
    num: i.num,
    label: tNav(`label.${i.key}`),
    // 01 mở thẳng space CRM đầu tiên người xem có; 02 (OGS-149) mở thẳng khi chỉ có 1 space có dự án (Scrum / CRM), ≥ 2 → trang
    // chọn space /projects. Không có → trang "Chưa có không gian".
    href: i.key === "crm" || i.key === "projects" ? spaceEntryHref(i.key, spaces) : i.href,
  }));
  // Menu người dùng = menu cũ (bố cục profile + quyền), bỏ mục đã có trên sidebar (Nhân sự → 06, Tổng quan CEO → 03).
  const sidebarHrefs = new Set(["/hr/employees", "/hr", "/ceo", "/chat"]);
  const tMenu = await getTranslations("common.menu");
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
    user: { name: dbUser.name || session.user.name || "", avatarUrl: dbUser.avatarUrl, roleText: roleBadgeText(dbUser.role) },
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
    <div className="relative flex h-screen overflow-hidden bg-[#EEF2EF] supports-[height:100dvh]:h-dvh">
      <PresenceHeartbeat />
      {/* OS notifications (leader tab only) + "(N)" unread prefix on the tab title. Render nothing. */}
      <DesktopNotifier currentUserId={session.user.id!} currentUserName={dbUser.name || session.user.name || null} />
      <TabTitleBadge serverUnreadCounts={unreadCounts as Record<string, number>} />
      {/* Sidebar cố định khi cuộn (vùng nội dung cuộn riêng) — OGS-74: máy tính 240px thu gọn được thành cột icon (nhớ trên máy),
          tablet 768–1023px luôn là cột icon; điện thoại → thanh đáy 5 mục (mục "Thêm" mở menu đầy đủ). */}
      <div className="hidden h-full md:flex">
        <DesktopSidebar {...shell} />
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <AppHeader shell={shell} quickCreate={quickCreate} />
        <DesktopNotifyBanner />
        <NetworkStatus />
        {/* Hàng nội dung: <main> cuộn riêng + chỗ gắn panel chi tiết 2 cột của máy tính (SidePanel dockKey — OGS-74). */}
        <div className="relative flex min-h-0 flex-1">
          <main id="app-main" className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain">
            <PullToRefresh />
            <MainContent spaces={spaces}>{children}</MainContent>
          </main>
          <div id={DETAIL_SLOT_ID} className="no-print hidden lg:contents" />
        </div>
        <MobileBottomNav shell={shell} />
        <FeedbackWidget />
        <KeyboardShortcuts />
        {/* OGS-146: gõ thẳng URL khu không có quyền → máy chủ đưa về Trang chủ kèm ?denied=… → thông báo "Không có quyền". */}
        <Suspense fallback={null}>
          <AccessDeniedNotice />
        </Suspense>
      </div>
    </div>
      </UserCardProvider>
      </ChatLocaleProvider>
    </RealtimeChatProvider>
  );
}
