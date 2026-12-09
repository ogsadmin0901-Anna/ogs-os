"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createDM, getOnlineUsers } from "@/actions/chat";
import { useChatUnreadCounts } from "@/components/chat/realtime-chat-provider";
import { CreateChannelDialog } from "@/components/chat/create-channel-dialog";
import { roleBadgeClass, roleBadgeText } from "@/components/chat/role-badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { cn } from "@/lib/utils";

// Danh sách kênh + tin nhắn riêng của 09 Chat (OGS-71): chuyển từ sidebar cũ vào cột trái của trang Chat, giữ nguyên hành vi
// (số chưa đọc realtime, trạng thái online ~15s, bấm người chưa có DM → tạo DM). Mobile: /chat chỉ hiện danh sách, vào 1 kênh
// thì danh sách ẩn (nút Quay lại của trình duyệt / breadcrumb để về).

export interface ChatNavChannel {
  id: string;
  name: string | null;
  type: string;
  members: { user: { id: string; name: string; avatarUrl?: string | null } }[];
}

export interface ChatNavUser {
  id: string;
  name: string;
  role: string;
  online: boolean;
  avatarUrl?: string | null;
}

/** Stable default — a fresh `{}` per render would look like a new server snapshot. */
const NO_UNREAD: Record<string, number> = {};

export function ChatChannelNav({
  currentUserId,
  channels,
  unreadCounts: serverUnreadCounts = NO_UNREAD,
  onlineUsers: onlineUsersProp,
}: {
  currentUserId: string;
  channels: ChatNavChannel[];
  unreadCounts?: Record<string, number>;
  onlineUsers: ChatNavUser[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const unreadCounts = useChatUnreadCounts(serverUnreadCounts);
  const [chatOpen, setChatOpen] = useState(true);
  const [usersOpen, setUsersOpen] = useState(true);
  const [showCreateChannel, setShowCreateChannel] = useState(false);

  // Presence realtime: poll trạng thái online ~15s (+ khi focus/visible) → chấm xanh/xám tự cập nhật. getOnlineUsers cache 10s.
  const [polledUsers, setPolledUsers] = useState<ChatNavUser[] | null>(null);
  const onlineUsers = polledUsers ?? onlineUsersProp;
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      getOnlineUsers()
        .then((rows) => {
          if (cancelled) return;
          setPolledUsers(rows.map((r) => ({ id: r.id, name: r.name ?? "", role: r.role ?? "", online: r.online, avatarUrl: r.avatarUrl })));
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

  const groupChannels = channels.filter((c) => c.type !== "DM");
  const dmChannels = channels.filter((c) => c.type === "DM");
  const totalUnread = Object.values(unreadCounts).reduce((s, n) => s + n, 0);

  const handleStartDM = useCallback(
    async (userId: string) => {
      try {
        const channel = await createDM(userId);
        router.push(`/chat/${channel.id}`);
        router.refresh();
      } catch {
        /* ignore */
      }
    },
    [router],
  );

  const onChannelPage = pathname.startsWith("/chat/");

  return (
    <aside
      aria-label="Kênh chat"
      className={cn(
        "min-h-0 w-full shrink-0 flex-col overflow-y-auto border-[#E5EAE6] bg-white px-2 py-3 scrollbar-thin md:flex md:w-60 md:border-r",
        onChannelPage ? "hidden" : "flex",
      )}
    >
      <div className="mb-1 flex items-center gap-1 px-2">
        <button type="button" onClick={() => setChatOpen(!chatOpen)} className="flex items-center gap-1">
          <Caret open={chatOpen} />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Kênh</span>
        </button>
        {totalUnread > 0 && <UnreadBadge n={totalUnread} />}
        <button
          type="button"
          onClick={() => setShowCreateChannel(true)}
          className="ml-auto flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-[#E8F0EA] hover:text-[#1E3A2B]"
          title="Tạo kênh mới"
          aria-label="Tạo kênh mới"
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
              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[12px] text-slate-400 transition-colors hover:bg-[#E8F0EA] hover:text-[#1E3A2B]"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
              Tạo kênh đầu tiên
            </button>
          )}
          {groupChannels.map((ch) => {
            const isActive = pathname === `/chat/${ch.id}`;
            const unread = unreadCounts[ch.id] ?? 0;
            return (
              <Link
                key={ch.id}
                href={`/chat/${ch.id}`}
                className={cn(
                  "group flex items-center gap-2 rounded-md px-2 py-1.5 text-[12px] font-medium transition-colors",
                  isActive ? "bg-[#E8F0EA] text-[#1E3A2B]" : "text-slate-700 hover:bg-slate-50 hover:text-slate-900",
                )}
              >
                <span className={cn("shrink-0", isActive ? "text-[#377301]" : "text-slate-400")}>
                  {ch.type === "PRIVATE" ? (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></svg>
                  ) : (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18" /></svg>
                  )}
                </span>
                <span className="flex-1 truncate">{ch.name}</span>
                {unread > 0 && <UnreadBadge n={unread} />}
              </Link>
            );
          })}
        </div>
      )}

      <div className="mb-1 mt-4 flex items-center gap-1 px-2">
        <button type="button" onClick={() => setUsersOpen(!usersOpen)} className="flex items-center gap-1">
          <Caret open={usersOpen} />
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Tin nhắn riêng</span>
        </button>
      </div>
      {usersOpen && (
        <div className="space-y-0.5">
          {dmChannels.map((ch) => {
            const other = ch.members.find((m) => m.user.id !== currentUserId)?.user;
            if (!other) return null;
            const isActive = pathname === `/chat/${ch.id}`;
            const unread = unreadCounts[ch.id] ?? 0;
            const info = onlineUsers.find((u) => u.id === other.id);
            // Hàng = [avatar → thẻ hồ sơ] + [link mở DM]; link phủ cả hàng (after:inset-0), avatar nằm trên (z-10).
            return (
              <div
                key={ch.id}
                className={cn(
                  "group relative flex items-center gap-2 rounded-md px-2 py-1.5 text-[12px] font-medium transition-colors",
                  isActive ? "bg-[#E8F0EA] text-[#1E3A2B]" : "text-slate-700 hover:bg-slate-50 hover:text-slate-800",
                )}
              >
                <UserCardTrigger userId={other.id} name={other.name} className="relative z-10 shrink-0">
                  <UserAvatar
                    name={other.name}
                    avatarUrl={other.avatarUrl ?? info?.avatarUrl}
                    className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-600"
                  >
                    <OnlineDot online={!!info?.online} />
                  </UserAvatar>
                </UserCardTrigger>
                <Link
                  href={`/chat/${ch.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2 after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#377301]/50"
                >
                  <span className="flex-1 truncate">{other.name ?? "Không rõ"}</span>
                  {unread > 0 ? (
                    <UnreadBadge n={unread} />
                  ) : info ? (
                    <span className={cn("shrink-0 rounded-full px-1 py-0.5 text-[8px] font-semibold", roleBadgeClass(info.role, "bg-green-100 text-green-600"))}>
                      {roleBadgeText(info.role)}
                    </span>
                  ) : null}
                </Link>
              </div>
            );
          })}
          {onlineUsers
            .filter((u) => u.id !== currentUserId && !dmChannels.some((ch) => ch.members.some((m) => m.user.id === u.id)))
            .sort((a, b) => (a.online === b.online ? (a.name ?? "").localeCompare(b.name ?? "") : a.online ? -1 : 1))
            .map((user) => (
              // Hàng = [avatar → thẻ hồ sơ] + [nút bắt đầu DM phủ cả hàng].
              <div key={user.id} className="relative flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[12px] text-slate-500 hover:bg-slate-50 hover:text-slate-600">
                <UserCardTrigger userId={user.id} name={user.name} className="relative z-10 shrink-0">
                  <UserAvatar
                    name={user.name}
                    avatarUrl={user.avatarUrl}
                    className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-500"
                  >
                    <OnlineDot online={user.online} />
                  </UserAvatar>
                </UserCardTrigger>
                <button
                  type="button"
                  onClick={() => handleStartDM(user.id)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#377301]/50"
                >
                  <span className={cn("flex-1 truncate", user.online ? "font-medium text-slate-700" : "text-slate-400")}>{user.name ?? "Không rõ"}</span>
                  <span className={cn("shrink-0 rounded-full px-1 py-0.5 text-[8px] font-semibold", roleBadgeClass(user.role, "bg-green-100 text-green-600"))}>
                    {roleBadgeText(user.role)}
                  </span>
                </button>
              </div>
            ))}
        </div>
      )}
      <CreateChannelDialog open={showCreateChannel} onOpenChange={setShowCreateChannel} />
    </aside>
  );
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={cn("text-slate-400 transition-transform", open && "rotate-90")}>
      <path d="M6 4L10 8L6 12" />
    </svg>
  );
}

function UnreadBadge({ n }: { n: number }) {
  return <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{n}</span>;
}

function OnlineDot({ online }: { online: boolean }) {
  return <span className={cn("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white", online ? "bg-green-500" : "bg-slate-300")} />;
}
