"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { createDM, getOnlineUsers } from "@/actions/chat";
import { actionErrorMessage } from "@/lib/action-error";
import { useChatUnreadCounts } from "@/components/chat/realtime-chat-provider";
import { CreateChannelDialog } from "@/components/chat/create-channel-dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { BrandMark, useBranding } from "@/components/branding/branding-provider";
import { spaceHomeHref } from "@/lib/space-types";
import { SidebarMenu, type SidebarMenuData } from "@/components/menu/sidebar-menu";
import { roleBadgeClass, roleBadgeText } from "@/components/chat/role-badge";

interface ChatChannel {
  id: string;
  name: string | null;
  type: string;
  members: { user: { id: string; name: string; avatarUrl?: string | null } }[];
  _count: { members: number; messages: number };
}

interface OnlineUser {
  id: string;
  name: string;
  role: string;
  online: boolean;
  avatarUrl?: string | null;
}

interface SpaceItem {
  id: string;
  name: string;
  key: string;
  type: string;
  /** Owner của space hoặc global ADMIN (server tính) — hiện "Delete space". */
  canDelete?: boolean;
}

interface SidebarProps {
  userRole: string;
  currentUserId: string;
  /** Menu chính đã ghép theo profile / cá nhân + quyền (QMSDEV-14). */
  menu: SidebarMenuData;
  chatChannels?: ChatChannel[];
  unreadCounts?: Record<string, number>;
  onlineUsers?: OnlineUser[];
  spaces?: SpaceItem[];
  /** RBAC "spaces.create" — hiện nút tạo space. */
  canCreateSpace?: boolean;
}

const SPACE_TYPE_ICON: Record<string, { bg: string }> = {
  SCRUM: { bg: "bg-gradient-to-br from-blue-400 to-blue-600" },
  CRM: { bg: "bg-gradient-to-br from-emerald-500 to-teal-600" },
};

/** Stable default — a fresh `{}` per render would look like a new server snapshot. */
const NO_UNREAD: Record<string, number> = {};
const MIN_WIDTH = 80;
const MAX_WIDTH = 360;
const DEFAULT_WIDTH = 220;
const COLLAPSE_THRESHOLD = 40;

export function Sidebar({ userRole, currentUserId, menu, chatChannels = [], unreadCounts: serverUnreadCounts = NO_UNREAD, onlineUsers: onlineUsersProp = [], spaces = [], canCreateSpace = false }: SidebarProps) {
  // Server unread snapshot merged with live realtime deltas (open channel = 0),
  // so badges update without a reload. Snapshot alone outside the provider.
  const unreadCounts = useChatUnreadCounts(serverUnreadCounts);
  // Tên + logo theo Cài đặt giao diện (OGS-9).
  const branding = useBranding();

  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState<number>(DEFAULT_WIDTH);
  const [resizing, setResizing] = useState(false);
  // Đang tuỳ chỉnh menu → nới sidebar tối thiểu 300px cho trình sửa (không đổi độ rộng đã lưu).
  const [editingMenu, setEditingMenu] = useState(false);

  // Track whether the collapsed state has been rehydrated from localStorage so we
  // don't persist the initial render default before reading the saved value.
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedWidth = localStorage.getItem("sidebar-width");
    if (savedWidth) {
      const n = parseInt(savedWidth, 10);
      if (!isNaN(n) && n >= MIN_WIDTH && n <= MAX_WIDTH) setWidth(n);
    }
    if (localStorage.getItem("sidebar-collapsed") === "true") setCollapsed(true);
    setHydrated(true);
  }, []);

  // Persist collapsed state on every change (covers toggle button + drag-to-edge).
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    localStorage.setItem("sidebar-collapsed", String(collapsed));
  }, [collapsed, hydrated]);

  useEffect(() => {
    if (!resizing) return;
    function onMove(e: MouseEvent) {
      const x = e.clientX;
      // Drag nearly to the edge → collapse to icon-only (keep current width so expanding restores it)
      if (x < COLLAPSE_THRESHOLD) {
        setCollapsed(true);
        return;
      }
      // Otherwise resize freely — ensure at least DEFAULT_WIDTH when dragging back out
      setCollapsed(false);
      setWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, x)));
    }
    function onUp() {
      setResizing(false);
      localStorage.setItem("sidebar-width", String(width));
    }
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [resizing, width]);
  const [chatOpen, setChatOpen] = useState(true);
  const [usersOpen, setUsersOpen] = useState(true);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [spaceMenuId, setSpaceMenuId] = useState<string | null>(null);

  // Đóng menu "..." của space khi click ra ngoài (không phải nút mở / menu).
  useEffect(() => {
    if (!spaceMenuId) return;
    function onDown(e: MouseEvent) {
      const t = e.target as HTMLElement;
      if (t.closest("[data-menu]") || t.closest("[data-menu-trigger]")) return;
      setSpaceMenuId(null);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [spaceMenuId]);

  const isAdmin = userRole === "ADMIN";
  const pathname = usePathname();

  // Heartbeat do <PresenceHeartbeat/> ở layout đảm nhiệm (mount/focus/visibility/60s).
  // Bỏ interval 30s trùng ở đây để khỏi ghi lastSeen gấp đôi mỗi phiên.

  // Presence realtime: poll trạng thái online ~15s (+ khi focus/visible) → chấm xanh/xám
  // tự cập nhật, KHỎI refresh trang. getOnlineUsers server-cache 10s nên không nặng.
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>(onlineUsersProp);
  useEffect(() => { setOnlineUsers(onlineUsersProp); }, [onlineUsersProp]);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      getOnlineUsers()
        .then((rows) => {
          if (cancelled) return;
          setOnlineUsers(rows.map((r) => ({ id: r.id, name: r.name ?? "", role: r.role ?? "", online: r.online, avatarUrl: r.avatarUrl })));
        })
        .catch(() => {});
    };
    const interval = setInterval(refresh, 15_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const navRouter = useRouter();
  const groupChannels = chatChannels.filter((c) => c.type !== "DM");
  const dmChannels = chatChannels.filter((c) => c.type === "DM");
  const totalUnread = Object.values(unreadCounts).reduce((s, n) => s + n, 0);

  const handleStartDM = useCallback(async (userId: string) => {
    try {
      const channel = await createDM(userId);
      navRouter.push(`/chat/${channel.id}`);
      navRouter.refresh();
    } catch { /* ignore */ }
  }, [navRouter]);

  function getDmOtherUser(ch: ChatChannel) {
    const other = ch.members.find((m) => m.user.id !== currentUserId);
    return other?.user;
  }

  return (
    <aside
      className={`relative flex flex-col border-r border-slate-200/70 bg-gradient-to-b from-white to-slate-50/40 overflow-hidden ${resizing ? "" : "transition-[width] duration-300 ease-in-out"}`}
      style={{ width: collapsed ? 68 : editingMenu ? Math.max(width, 300) : width }}
    >
      {/* Resize handle — right edge (available in both expanded and collapsed) */}
      <div
        onMouseDown={(e) => { e.preventDefault(); setResizing(true); }}
        className={`absolute right-0 top-0 h-full w-1 cursor-col-resize group z-20 ${resizing ? "bg-blue-400/40" : "hover:bg-blue-300/40"}`}
        title="Drag to resize"
      >
        <div className={`absolute right-0 top-1/2 h-8 w-[3px] -translate-y-1/2 rounded-full transition-colors ${resizing ? "bg-blue-500" : "bg-transparent group-hover:bg-blue-400"}`} />
      </div>
      {/* Header */}
      <div className="flex h-14 items-center justify-between border-b border-slate-100 px-3">
        {!collapsed ? (
          <Link href="/calendar" className="flex min-w-0 items-center gap-2">
            <BrandMark src={branding.logoUrl} priority />
            <span className="truncate text-[14px] font-bold tracking-tight text-slate-900">
              {branding.appName}
            </span>
          </Link>
        ) : (
          <div />
        )}
        <button
          onClick={() => {
            if (collapsed) {
              // Expanding: restore to default width if current is too small
              if (width < 150) setWidth(DEFAULT_WIDTH);
              setCollapsed(false);
            } else {
              setCollapsed(true);
            }
          }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          title={collapsed ? "Expand menu" : "Collapse menu"}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={`transition-transform duration-300 ${collapsed ? "rotate-180" : ""}`}>
            <path d="M21 18H3M21 12H9M21 6H3" />
          </svg>
        </button>
      </div>

      {/* Nav */}
      <nav className="relative flex-1 overflow-y-auto px-3 pt-2 pb-2 scrollbar-thin">
        <SidebarMenu menu={menu} collapsed={collapsed} onEditingChange={setEditingMenu} />
        {/* Spaces — collapsed icon-only mode */}
        {collapsed && spaces.length > 0 && (
          <div className="mt-3 space-y-1">
            <div className="mx-auto h-px w-6 bg-slate-200" />
            {spaces.map((space) => {
              const isSpaceActive = pathname.startsWith(`/spaces/${space.id}`);
              const typeInfo = SPACE_TYPE_ICON[space.type] ?? SPACE_TYPE_ICON.SCRUM;
              return (
                <Link key={space.id} href={spaceHomeHref(space.id)} title={space.name}
                  className={`flex h-9 items-center justify-center rounded-lg transition-colors ${isSpaceActive ? "bg-blue-50" : "hover:bg-slate-100/70"}`}>
                  <span className={`flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold ${typeInfo.bg} text-white shadow-sm ring-1 ring-black/5`}>
                    {space.name.charAt(0).toUpperCase()}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
        {/* Spaces section — luôn hiện (kể cả khi chưa có space); nút tạo space chỉ khi có quyền "spaces.create" */}
        {!collapsed && (
          <div className="mt-3">
            <div className="flex items-center gap-1 px-3 pt-1 mb-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Spaces</span>
              {canCreateSpace && (
                <Link href="/spaces/new" className="ml-auto flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="New space">
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                </Link>
              )}
            </div>
            {canCreateSpace && spaces.length === 0 && (
              <Link
                href="/spaces/new"
                className="mx-1 flex items-center gap-2 rounded-lg border border-dashed border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-500 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                Tạo space đầu tiên
              </Link>
            )}
            <div className="space-y-0.5">
              {spaces.map((space) => {
                const isSpaceActive = pathname.startsWith(`/spaces/${space.id}`);
                const typeInfo = SPACE_TYPE_ICON[space.type] ?? SPACE_TYPE_ICON.SCRUM;

                return (
                  <div key={space.id}>
                    {/* Space row */}
                    <div className={`group flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${isSpaceActive ? "bg-blue-50/70 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-100/60 hover:text-slate-800"}`}>
                      <Link href={spaceHomeHref(space.id)} className="flex flex-1 items-center gap-2 min-w-0">
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold ${typeInfo.bg} text-white shadow-sm ring-1 ring-black/5`}>
                          {space.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="truncate flex-1">{space.name}</span>
                      </Link>
                      {/* "..." menu — always visible for admin */}
                      <div className="relative">
                        <button data-menu-trigger onClick={() => setSpaceMenuId(spaceMenuId === space.id ? null : space.id)}
                          className={`shrink-0 flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition-[opacity,color,background-color] ${isAdmin ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`} title="More" aria-label="Space options">
                          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
                        </button>
                        {spaceMenuId === space.id && (
                          <div data-menu className="absolute right-0 top-full z-30 mt-1 w-[140px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                            <Link href={`/spaces/${space.id}/settings`} onClick={() => setSpaceMenuId(null)}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>
                              Settings
                            </Link>
                            {space.canDelete && (
                              <button onClick={async () => {
                                if (!confirm(`Delete space "${space.name}"? All data will be lost.`)) { setSpaceMenuId(null); return; }
                                try {
                                  const { deleteSpace } = await import("@/actions/spaces");
                                  await deleteSpace(space.id);
                                  setSpaceMenuId(null);
                                  navRouter.push("/spaces");
                                  navRouter.refresh();
                                } catch (err) {
                                  toast.error(actionErrorMessage(err, "Không xoá được space"));
                                }
                              }} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-red-500 hover:bg-red-50">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                                Delete space
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* SCRUM sub-items */}
                    {space.type === "SCRUM" && isSpaceActive && (
                      [{
                        href: `/spaces/${space.id}`,
                        label: "Board",
                        exact: true,
                        icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>,
                      }, {
                        href: `/spaces/${space.id}/test-cases`,
                        label: "Test Cases",
                        icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" /></svg>,
                      }, {
                        href: `/spaces/${space.id}/bugs`,
                        label: "Bugs",
                        icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M8 2l1.88 1.88M14.12 3.88L16 2M9 7.13v-1a3.003 3.003 0 116 0v1" /><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 014-4h4a4 4 0 014 4v3c0 3.3-2.7 6-6 6z" /></svg>,
                      }, {
                        href: `/spaces/${space.id}/quality`,
                        label: "Quality",
                        icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 20V10M12 20V4M6 20v-6" /></svg>,
                      }].map((item) => {
                        const isExact = "exact" in item && item.exact;
                        const isItemActive = isExact
                          ? (pathname === item.href || pathname === `${item.href}/`)
                          : pathname.startsWith(item.href);
                        return (
                          <Link key={item.href} href={item.href}
                            className={`flex items-center gap-2 rounded-lg ml-5 px-3 py-1 text-[11px] font-medium transition-colors ${isItemActive ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:bg-slate-50 hover:text-slate-600"}`}>
                            {item.icon}
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })
                    )}
                  </div>
                );
              })}
              <Link href="/spaces" className="flex items-center gap-2 rounded-lg px-3 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-600">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2 4h12M2 8h12M2 12h12" /></svg>
                All spaces
              </Link>
            </div>
          </div>
        )}

        {/* Chat section */}
        {!collapsed && (
          <div className="mt-3">
            <div className="flex items-center gap-1 px-3 pt-1 mb-1">
              <button onClick={() => setChatOpen(!chatOpen)} className="flex items-center gap-1">
                <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={`text-slate-400 transition-transform ${chatOpen ? "rotate-90" : ""}`}><path d="M6 4L10 8L6 12" /></svg>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Chat</span>
              </button>
              {totalUnread > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{totalUnread}</span>}
              <button
                type="button"
                onClick={() => setShowCreateChannel(true)}
                className="ml-auto flex h-5 w-5 items-center justify-center rounded text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600"
                title="Tạo kênh mới"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
              </button>
            </div>
            {chatOpen && (
              <div className="space-y-0.5">
                {groupChannels.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCreateChannel(true)}
                    className="flex w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-[12px] text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600"
                  >
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                    Tạo kênh đầu tiên
                  </button>
                )}
                {groupChannels.map((ch) => {
                  const isActive = pathname === `/chat/${ch.id}`;
                  const unread = unreadCounts[ch.id] ?? 0;
                  return (
                    <Link key={ch.id} href={`/chat/${ch.id}`}
                      className={`group flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${isActive ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50 hover:text-slate-900"}`}>
                      <span className={`shrink-0 ${isActive ? "text-blue-500" : "text-slate-400"}`}>
                        {ch.type === "PRIVATE" ? (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></svg>
                        ) : (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18" /></svg>
                        )}
                      </span>
                      <span className="truncate flex-1">{ch.name}</span>
                      {unread > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{unread}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Direct Messages — all users with online status */}
        {!collapsed && (
          <div className="mt-3">
            <div className="flex items-center gap-1 px-3 pt-1 mb-1">
              <button onClick={() => setUsersOpen(!usersOpen)} className="flex items-center gap-1">
                <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={`text-slate-400 transition-transform ${usersOpen ? "rotate-90" : ""}`}><path d="M6 4L10 8L6 12" /></svg>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Direct Messages</span>
              </button>
            </div>
            {usersOpen && (
              <div className="space-y-0.5 max-h-[240px] overflow-y-auto">
                {/* Existing DM conversations first */}
                {dmChannels.map((ch) => {
                  const other = getDmOtherUser(ch);
                  if (!other) return null;
                  const isActive = pathname === `/chat/${ch.id}`;
                  const unread = unreadCounts[ch.id] ?? 0;
                  const isOnline = onlineUsers.find((u) => u.id === other.id)?.online;
                  // Hàng = [avatar → thẻ hồ sơ] + [link mở DM]; link phủ cả hàng (after:inset-0), avatar nằm trên (z-10).
                  return (
                    <div key={ch.id}
                      className={`group relative flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${isActive ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50 hover:text-slate-800"}`}>
                      <UserCardTrigger userId={other.id} name={other.name} className="relative z-10 shrink-0">
                        <UserAvatar name={other.name} avatarUrl={other.avatarUrl ?? onlineUsers.find((u) => u.id === other.id)?.avatarUrl}
                          className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-600">
                          <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${isOnline ? "bg-green-500" : "bg-slate-300"}`} />
                        </UserAvatar>
                      </UserCardTrigger>
                      <Link href={`/chat/${ch.id}`} className="flex min-w-0 flex-1 items-center gap-2 after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-blue-500/50">
                        <span className="truncate flex-1">{other.name ?? "Unknown"}</span>
                        {unread > 0 ? (
                          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{unread}</span>
                        ) : (() => {
                          const userInfo = onlineUsers.find((u) => u.id === other.id);
                          return userInfo ? <span className={`shrink-0 rounded-full px-1 py-0.5 text-[8px] font-semibold ${roleBadgeClass(userInfo.role, "bg-green-100 text-green-600")}`}>{roleBadgeText(userInfo.role)}</span> : null;
                        })()}
                      </Link>
                    </div>
                  );
                })}
                {/* All other users (no DM yet) */}
                {onlineUsers
                  .filter((u) => u.id !== currentUserId && !dmChannels.some((ch) => ch.members.some((m) => m.user.id === u.id)))
                  .sort((a, b) => (a.online === b.online ? (a.name ?? "").localeCompare(b.name ?? "") : a.online ? -1 : 1))
                  .map((user) => (
                    // Hàng = [avatar → thẻ hồ sơ] + [nút bắt đầu DM phủ cả hàng].
                    <div key={user.id} className="relative flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] text-slate-500 hover:bg-slate-50 hover:text-slate-600 cursor-pointer">
                      <UserCardTrigger userId={user.id} name={user.name} className="relative z-10 shrink-0">
                        <UserAvatar name={user.name} avatarUrl={user.avatarUrl}
                          className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-500">
                          <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${user.online ? "bg-green-500" : "bg-slate-300"}`} />
                        </UserAvatar>
                      </UserCardTrigger>
                      <button type="button" onClick={() => handleStartDM(user.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-blue-500/50">
                        <span className={`truncate flex-1 ${user.online ? "text-slate-700 font-medium" : "text-slate-400"}`}>{user.name ?? "Unknown"}</span>
                        <span className={`shrink-0 rounded-full px-1 py-0.5 text-[8px] font-semibold ${roleBadgeClass(user.role, "bg-green-100 text-green-600")}`}>{roleBadgeText(user.role)}</span>
                      </button>
                    </div>
                ))}
              </div>
            )}
          </div>
        )}
      </nav>

      <CreateChannelDialog open={showCreateChannel} onOpenChange={setShowCreateChannel} />
    </aside>
  );
}
