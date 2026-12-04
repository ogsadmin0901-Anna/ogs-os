import { redirect } from "next/navigation";
import { after } from "next/server";
import { dueWaitingReminderKey, runWaitingReminder } from "@/lib/waiting/waiting-reminder";
import { requireAuth } from "@/lib/require-auth";
import { auth, signOut } from "@/lib/auth";
import { db } from "@/lib/db";
import { getMyPermissionKeys, isAdminUser } from "@/lib/rbac/can";
import { Sidebar } from "@/components/sidebar";
import { UserMenu } from "@/components/user-menu";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { getChannels, getUnreadCounts, getOnlineUsers } from "@/actions/chat";
import { getSpaces } from "@/actions/spaces";
import { isHiddenSpaceType } from "@/lib/space-types";
import { listOwnedSpaceIds } from "@/lib/space-ownership";
import { MobileNav } from "@/components/mobile-nav";
import { FeedbackWidget } from "@/components/feedback-widget";
import { QuickCreateButton } from "@/components/quick-create/quick-create-button";
import { MainContent } from "@/components/main-content";
import { BrandMark } from "@/components/branding/branding-provider";
import { getBranding } from "@/lib/branding";
import { PresenceHeartbeat } from "@/components/presence-heartbeat";
import { RealtimeChatProvider } from "@/components/chat/realtime-chat-provider";
import { UserCardProvider } from "@/components/users/user-card/user-card-provider";
import { DesktopNotifier } from "@/components/notifications/desktop-notifier";
import { DesktopNotifyBanner } from "@/components/notifications/desktop-notify-banner";
import { TabTitleBadge } from "@/components/notifications/tab-title-badge";
import { ensureChatPubSub } from "@/lib/chat-pubsub";
import { loadMyMenu } from "@/lib/menu/menu-server";
import { ADMIN_ONLY_PERM, resolveMenu, visibleLayout } from "@/lib/menu/menu-layout";

// Menu chính: danh sách trang có sẵn ở src/lib/menu/menu-layout.ts (BUILTIN_MENU), bố cục theo profile / cá nhân (QMSDEV-14).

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
  const reminderKey = await dueWaitingReminderKey(dbUser.id).catch(() => null);
  if (reminderKey) {
    const authzSession = await requireAuth().catch(() => null);
    if (authzSession) after(() => runWaitingReminder(authzSession, reminderKey));
  }

  // Nav gate theo PERMISSION (RBAC): mục built-in có `perm` chỉ hiện khi có quyền đó (admin có mọi key).
  // Calendar/Workflow không gắn quyền = luôn hiện (Dashboard + My Tasks đã gộp vào Calendar — trang chủ "/" → /calendar).
  // Bố cục (thứ tự, nhóm, ẩn, link) theo profile / cá nhân.
  const [permKeyList, isAdmin] = await Promise.all([getMyPermissionKeys(session.user.id!), isAdminUser(session.user.id!)]);
  const permKeys = new Set<string>(permKeyList);
  // Mục chỉ admin (Cài đặt giao diện — OGS-9) không có key trong catalog quyền → kiểm riêng.
  const canSee = (perm: string) => (perm === ADMIN_ONLY_PERM ? isAdmin : permKeys.has(perm));
  const ITEM_PERM: Record<string, string> = {
    "/quality": "quality.view",
  };
  const canSeeNav = (href: string) => !ITEM_PERM[href] || permKeys.has(ITEM_PERM[href]);
  const myMenu = await loadMyMenu(session.user.id!);
  const menu = {
    sections: resolveMenu(myMenu.layout, canSee),
    editable: visibleLayout(myMenu.layout, canSee),
    source: myMenu.source,
    locked: myMenu.locked,
    profileName: myMenu.profileName,
  };
  // Thanh điều hướng mobile: cùng luật quyền với sidebar (Chat / Spaces / Calendar — gồm tab My Tasks — luôn có).
  const mobileHrefs = ["/spaces", "/calendar", "/quality", "/chat"].filter(canSeeNav);
  const canCreateSpace = permKeys.has("spaces.create");

  const [chatChannels, unreadCounts, onlineUsers, userSpaces, ownedSpaceIds, branding] = await Promise.all([
    getChannels().catch(() => []),
    getUnreadCounts().catch(() => ({})),
    getOnlineUsers().catch(() => []),
    getSpaces().catch(() => []),
    listOwnedSpaceIds(session.user.id!),
    getBranding(),
  ]);
  // "Delete space" ở sidebar: Owner của space hoặc global ADMIN (enum) — khớp deleteSpace (actions/spaces.ts).
  const ownedSpaces = new Set(ownedSpaceIds);
  const isGlobalAdmin = dbUser.role === "ADMIN";

  async function handleSignOut() {
    "use server";
    await signOut({ redirect: true, redirectTo: "/login" });
  }

  return (
    <RealtimeChatProvider currentUserId={session.user.id!}>
      <UserCardProvider>
    {/* relative + overflow-hidden ở khung ngoài, relative ở từng vùng cuộn: phần tử absolute không có cha relative (sr-only,
        tooltip…) bám theo vùng cuộn thay vì cả trang — nếu không, document dài hơn màn hình và cuộn tới đáy lộ khoảng trống
        dưới khung (owner 2026-10-30, Công việc tuần / Roles). */}
    <div className="relative flex h-screen overflow-hidden bg-[#f1f3f5]">
      <PresenceHeartbeat />
      {/* OS notifications (leader tab only) + "(N)" unread prefix on the tab title. Render nothing. */}
      <DesktopNotifier currentUserId={session.user.id!} currentUserName={dbUser.name || session.user.name || null} />
      <TabTitleBadge serverUnreadCounts={unreadCounts as Record<string, number>} />
      <div className="hidden md:flex h-screen">
        <Sidebar
          userRole={session.user.role}
          currentUserId={session.user.id!}
          menu={menu}
          chatChannels={chatChannels as Parameters<typeof Sidebar>[0]["chatChannels"]}
          unreadCounts={unreadCounts as Record<string, number>}
          onlineUsers={onlineUsers}
          // Space DISCOVERY cũ (đã ngừng — docs/discovery-removal.md) không hiện ở sidebar.
          spaces={userSpaces
            .filter((s) => !isHiddenSpaceType(s.type))
            .map((s) => ({ id: s.id, name: s.name, key: s.key, type: s.type, canDelete: isGlobalAdmin || ownedSpaces.has(s.id) }))}
          canCreateSpace={canCreateSpace}
        />
      </div>
      <div className="relative flex flex-1 flex-col overflow-auto">
        {/* Top bar */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 md:px-8">
          <div className="group flex min-w-0 items-center gap-3">
            {/* Mobile: show logo */}
            <div className="flex shrink-0 items-center gap-2 md:hidden">
              <BrandMark src={branding.logoUrl} />
              <span className="truncate text-[14px] font-bold text-slate-900">{branding.appName}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell />
            <UserMenu userName={dbUser.name || session.user.name || ""} avatarUrl={dbUser.avatarUrl} userRole={session.user.role} signOutAction={handleSignOut} />
          </div>
        </div>
        <DesktopNotifyBanner />
        <main className="relative flex-1 overflow-auto pb-16 md:pb-0">
          <MainContent>{children}</MainContent>
        </main>
        <MobileNav allowedHrefs={mobileHrefs} />
        {/* Góc dưới bên phải: nút "Tạo việc" (EXC-1731) ngay trên nút Gửi phản hồi. */}
        <QuickCreateButton />
        <FeedbackWidget />
      </div>
    </div>
      </UserCardProvider>
    </RealtimeChatProvider>
  );
}
