"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageCirclePlus, MoreHorizontal, Plus, Search, Trash2, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createDM, getOnlineUsers, hideConversation } from "@/actions/chat";
import { useChatUnreadCounts, useNoteChannelRead } from "@/components/chat/realtime-chat-provider";
import { ChatSwipeRow } from "@/components/chat/chat-row-swipe";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { CreateChannelDialog } from "@/components/chat/create-channel-dialog";
import { CreateDmDialog } from "@/components/chat/create-dm-dialog";
import { getAvatarColor } from "@/components/chat/chat-format";
import { useChatLocale } from "@/components/chat/chat-locale";
import { UserAvatar } from "@/components/ui/user-avatar";
import { OnlineDot } from "@/components/users/online-dot";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { messagePreview } from "@/lib/desktop-notify-rules";
import type { RealtimeEvent } from "@/lib/realtime-events";
import { cn } from "@/lib/utils";
import {
  CHAT_LIST_TABS,
  buildChatList,
  filterChatList,
  formatListTime,
  humanPeople,
  laterHiddenAt,
  peopleToStart,
  toChatListPerson,
  type ChatListItem,
  type ChatListLastMessage,
  type ChatListPerson,
  type ChatListTab,
} from "@/lib/chat/chat-list-model";

// Cột trái 09 Chat — danh sách hội thoại kiểu Zalo (OGS-225, Anna 23/12; trước là 2 khối KÊNH / TIN NHẮN RIÊNG — OGS-71, OGS-37).
//   - Kênh + tin nhắn riêng gộp 1 danh sách, mỗi hội thoại 1 dòng: avatar, tên, tin cuối, giờ, số chưa đọc; mới nhất lên đầu.
//   - Trên cùng: ô tìm + nút Tạo mới (Tin nhắn mới / Tạo kênh), tab nhỏ Tất cả / Kênh / Cá nhân.
//   - Ẩn kênh của dự án đã xoá và tin nhắn riêng với bot; không còn nhãn vai. Luật: lib/chat/chat-list-model.ts.
//   - Tin cuối: server nạp lúc dựng trang (lib/chat/chat-last-messages) + cập nhật realtime (new_message / edit_message / delete_message).
//   - Số chưa đọc realtime, chấm online (poll ~15s) giữ như cũ. Mobile: /chat chỉ hiện danh sách, vào 1 kênh thì danh sách ẩn.
//   - OGS-393 "Xoá" hội thoại = ẩn với chính mình (actions/chat hideConversation): điện thoại vuốt trái dòng (chat-row-swipe.tsx),
//     máy tính chuột phải hoặc nút ⋯ trên dòng → hộp xác nhận. Ẩn ngay ở trình duyệt (localHidden) rồi nạp lại; có tin mới hơn mốc
//     ẩn thì hội thoại tự hiện lại (luật: chat-list-model isHiddenByUser). Đang mở đúng hội thoại đó → về /chat.

export interface ChatNavChannel {
  id: string;
  name: string | null;
  type: string;
  /** Loại kênh (OGS-37): company | project. */
  kind?: string | null;
  projectId?: string | null;
  /** Tên dự án chụp lại khi dự án bị xoá. */
  projectName?: string | null;
  /** Dự án đang gắn — chỉ có khi người xem xem được dự án. */
  project?: { id: string; name: string; spaceId: string } | null;
  updatedAt?: string | Date | null;
  /** OGS-393 — lúc người xem ẩn hội thoại (trống = không ẩn). */
  hiddenAt?: string | Date | null;
  members: { user: { id: string; name: string; avatarUrl?: string | null; role?: string | null } }[];
}

export type ChatNavUser = ChatListPerson & { online: boolean };

/** Stable defaults — a fresh `{}` per render would look like a new server snapshot. */
const NO_UNREAD: Record<string, number> = {};
const NO_LAST: Record<string, ChatListLastMessage> = {};

const AVATAR_CLASS = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold text-white";

export function ChatChannelNav({
  currentUserId,
  channels,
  unreadCounts: serverUnreadCounts = NO_UNREAD,
  lastMessages: serverLastMessages = NO_LAST,
  onlineUsers: onlineUsersProp,
}: {
  currentUserId: string;
  channels: ChatNavChannel[];
  unreadCounts?: Record<string, number>;
  lastMessages?: Record<string, ChatListLastMessage>;
  onlineUsers: ChatNavUser[];
}) {
  const tr = useTranslations("components.chat.chatChannelNav");
  const { t, locale } = useChatLocale();
  const pathname = usePathname();
  const router = useRouter();
  const unreadCounts = useChatUnreadCounts(serverUnreadCounts);
  const [tab, setTab] = useState<ChatListTab>("all");
  const [query, setQuery] = useState("");
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [showCreateDm, setShowCreateDm] = useState(false);
  const [now] = useState(() => new Date());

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
          setPolledUsers(rows.map(toChatListPerson));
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

  // Tin cuối realtime: chồng lên bản server (bản nào mới hơn thì lấy). Bản server mới (router.refresh) tự thắng các tin cũ hơn nó.
  const [liveLast, setLiveLast] = useState<Record<string, ChatListLastMessage>>({});
  const lastMessages = useMemo(() => {
    const merged: Record<string, ChatListLastMessage> = { ...serverLastMessages };
    for (const [channelId, live] of Object.entries(liveLast)) {
      const server = merged[channelId];
      if (!server || Date.parse(live.createdAt) >= Date.parse(server.createdAt)) merged[channelId] = live;
    }
    return merged;
  }, [serverLastMessages, liveLast]);
  const lastRef = useRef(lastMessages);
  useEffect(() => {
    lastRef.current = lastMessages;
  }, [lastMessages]);

  const onEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type === "new_message") {
        if (event.parentId) return; // trả lời trong luồng không đổi tin cuối của kênh
        const last: ChatListLastMessage = {
          id: event.messageId,
          authorId: event.author.id,
          authorName: event.author.name ?? "",
          preview: messagePreview(event.content, event.attachments),
          createdAt: event.createdAt,
        };
        setLiveLast((prev) => ({ ...prev, [event.channelId]: last }));
        return;
      }
      if (event.type === "edit_message") {
        const current = lastRef.current[event.channelId];
        if (!current || current.id !== event.messageId) return;
        setLiveLast((prev) => ({ ...prev, [event.channelId]: { ...current, preview: messagePreview(event.content, event.attachments) } }));
        return;
      }
      if (event.type === "delete_message") {
        // Xoá đúng tin cuối → nạp lại danh sách (tin cuối mới do server tính).
        if (lastRef.current[event.channelId]?.id !== event.messageId) return;
        setLiveLast((prev) => {
          const rest = { ...prev };
          delete rest[event.channelId];
          return rest;
        });
        router.refresh();
      }
    },
    [router],
  );
  useRealtimeEvents(onEvent);

  // OGS-393: hội thoại vừa ẩn ở tab này (id → mốc ẩn ISO) — ẩn ngay, không chờ router.refresh. Gộp với mốc ẩn của server (lấy mốc mới hơn).
  const [localHidden, setLocalHidden] = useState<Record<string, string>>({});
  const listChannels = useMemo(
    () => channels.map((c) => (localHidden[c.id] ? { ...c, hiddenAt: laterHiddenAt(c.hiddenAt, localHidden[c.id]) } : c)),
    [channels, localHidden],
  );

  const activeId = pathname.match(/^\/chat\/([^/?#]+)/)?.[1] ?? null;
  const items = useMemo(
    () => buildChatList(listChannels, lastMessages, currentUserId, { activeId, unread: unreadCounts }),
    [listChannels, lastMessages, currentUserId, activeId, unreadCounts],
  );
  const visibleItems = useMemo(() => filterChatList(items, tab, query), [items, tab, query]);
  const starters = useMemo(
    () => (tab === "channels" ? [] : peopleToStart(onlineUsers, listChannels, currentUserId, query, lastMessages)),
    [tab, onlineUsers, listChannels, currentUserId, query, lastMessages],
  );
  const dmPeople = useMemo(() => humanPeople(onlineUsers, currentUserId), [onlineUsers, currentUserId]);
  const onlineById = useMemo(() => new Map(onlineUsers.map((u) => [u.id, u.online])), [onlineUsers]);
  const tabUnread = useMemo(() => {
    const sum = (kind: ChatListItem["kind"] | null) =>
      items.reduce((s, item) => (kind && item.kind !== kind ? s : s + (unreadCounts[item.id] ?? 0)), 0);
    return { all: sum(null), channels: sum("channel"), people: sum("dm") } satisfies Record<ChatListTab, number>;
  }, [items, unreadCounts]);

  const handleStartDM = useCallback(
    async (userId: string) => {
      try {
        const channel = await createDM(userId);
        setQuery("");
        router.push(`/chat/${channel.id}`);
        router.refresh();
      } catch {
        /* ignore */
      }
    },
    [router],
  );

  // OGS-393 — Xoá (ẩn với mình): 1 dòng vuốt mở mỗi lần (điện thoại), menu chuột phải / ⋯ (máy tính), hộp xác nhận.
  const [swipeOpenKey, setSwipeOpenKey] = useState<string | null>(null);
  const swipeOpen = useMemo(() => ({ openKey: swipeOpenKey, setOpenKey: setSwipeOpenKey }), [swipeOpenKey]);
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null);
  const closeRowMenu = useCallback(() => setRowMenu(null), []);
  const [confirmItem, setConfirmItem] = useState<ChatListItem | null>(null);
  const [hiding, setHiding] = useState(false);
  const noteChannelRead = useNoteChannelRead();

  const closeConfirm = useCallback(() => {
    if (hiding) return;
    setConfirmItem(null);
    setSwipeOpenKey(null);
  }, [hiding]);

  const confirmHide = useCallback(async () => {
    if (!confirmItem) return;
    const id = confirmItem.id;
    setHiding(true);
    try {
      const { hiddenAt } = await hideConversation(id);
      // Ẩn = đã đọc: số chưa đọc ở menu / tab không còn treo.
      noteChannelRead(id, hiddenAt);
      setLocalHidden((prev) => ({ ...prev, [id]: new Date(hiddenAt).toISOString() }));
      setConfirmItem(null);
      setSwipeOpenKey(null);
      toast.success(tr("daXoa"));
      if (id === activeId) router.push("/chat");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("xoaLoi")));
    } finally {
      setHiding(false);
    }
  }, [confirmItem, noteChannelRead, activeId, router, tr]);

  const tabLabel: Record<ChatListTab, string> = { all: tr("tabTatCa"), channels: tr("tabKenh"), people: tr("tabCaNhan") };
  const searching = query.trim().length > 0;

  return (
    <aside
      aria-label={t("nav.listLabel")}
      className={cn(
        "min-h-0 w-full shrink-0 flex-col border-os-line bg-white md:flex md:w-72 md:border-r",
        activeId ? "hidden" : "flex",
      )}
    >
      <div className="space-y-2 px-3 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <label className="relative flex min-w-0 flex-1 items-center">
            <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
              placeholder={tr("timKiem")}
              aria-label={tr("timKiem")}
              className="h-8 w-full min-w-0 rounded-full border border-transparent bg-slate-100 pl-8 pr-7 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-os-accent/40 focus:bg-white focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {searching && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={tr("xoaTimKiem")}
                className="absolute right-1.5 flex size-5 items-center justify-center rounded-full text-slate-400 hover:text-slate-600"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </label>
          <NewMenu
            label={tr("taoMoi")}
            items={[
              { key: "dm", label: tr("tinNhanMoi"), icon: <MessageCirclePlus className="size-4" aria-hidden />, onSelect: () => setShowCreateDm(true) },
              { key: "channel", label: tr("taoKenh"), icon: <Users className="size-4" aria-hidden />, onSelect: () => setShowCreateChannel(true) },
            ]}
          />
        </div>
        <div role="tablist" aria-label={tr("locHoiThoai")} className="flex gap-1">
          {CHAT_LIST_TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "flex h-7 items-center gap-1 rounded-full px-3 text-[12px] font-medium transition-colors",
                tab === key ? "bg-os-soft text-os-ink" : "text-slate-500 hover:bg-slate-100 hover:text-slate-700",
              )}
            >
              {tabLabel[key]}
              {tabUnread[key] > 0 && <span className="size-1.5 rounded-full bg-red-500" aria-label={tr("chuaDoc", { count: tabUnread[key] })} />}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3 scrollbar-thin" data-chat-list>
        {visibleItems.length > 0 && (
          <ul className="space-y-0.5">
            {visibleItems.map((item) => (
              <li
                key={item.id}
                className="group relative"
                onContextMenu={(e) => {
                  // Máy tính: chuột phải trên dòng → menu Xoá ngay chỗ con trỏ (thay menu của trình duyệt).
                  e.preventDefault();
                  setSwipeOpenKey(null);
                  setRowMenu({ item, x: e.clientX, y: e.clientY });
                }}
              >
                <ChatSwipeRow rowKey={item.id} open={swipeOpen} onDelete={() => setConfirmItem(item)} deleteLabel={tr("xoa")}>
                  <ConversationRow
                    item={item}
                    active={item.id === activeId}
                    unread={unreadCounts[item.id] ?? 0}
                    online={item.peer ? !!onlineById.get(item.peer.id) : false}
                    currentUserId={currentUserId}
                    time={item.lastMessage ? formatListTime(item.lastMessage.createdAt, now, locale, tr("homQua")) : ""}
                    labels={{ you: tr("ban"), unknown: tr("khongRo"), untitled: tr("kenhKhongTen"), noMessages: tr("chuaCoTin") }}
                  />
                </ChatSwipeRow>
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={rowMenu?.item.id === item.id}
                  aria-label={tr("thaoTac", { name: item.title ?? (item.kind === "dm" ? tr("khongRo") : tr("kenhKhongTen")) })}
                  title={tr("thaoTac", { name: item.title ?? (item.kind === "dm" ? tr("khongRo") : tr("kenhKhongTen")) })}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setRowMenu((prev) => (prev?.item.id === item.id ? null : { item, x: rect.right, y: rect.bottom + 4, alignRight: true }));
                  }}
                  className={cn(
                    "absolute right-2 top-1/2 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-os-line bg-white text-slate-500 shadow-sm transition-opacity hover:text-slate-800 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 md:flex",
                    rowMenu?.item.id === item.id ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                  )}
                  data-chat-row-more
                >
                  <MoreHorizontal className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        {starters.length > 0 && (
          <div className="mt-2">
            <p className="px-2 pb-1 pt-2 text-[11px] font-semibold text-slate-500">{tr("batDauTroChuyen")}</p>
            <ul className="space-y-0.5">
              {starters.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    onClick={() => handleStartDM(person.id)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-50"
                  >
                    <UserAvatar name={person.name} avatarUrl={person.avatarUrl} className={cn(AVATAR_CLASS, getAvatarColor(person.name))}>
                      <OnlineDot online={!!person.online} />
                    </UserAvatar>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800">{person.name || tr("khongRo")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {visibleItems.length === 0 && starters.length === 0 && (
          <p className="px-3 py-8 text-center text-[12px] text-slate-400">{searching ? tr("khongTimThay") : tr("chuaCoHoiThoai")}</p>
        )}
      </div>

      {rowMenu && (
        <RowMenu
          state={rowMenu}
          deleteLabel={tr("xoa")}
          onClose={closeRowMenu}
          onDelete={() => {
            setConfirmItem(rowMenu.item);
            setRowMenu(null);
          }}
        />
      )}
      <ConfirmDialog
        open={confirmItem !== null}
        title={tr("xoaTieuDe")}
        description={tr("xoaMoTa")}
        confirmLabel={tr("xoa")}
        cancelLabel={tr("huy")}
        busyLabel={tr("dangXoa")}
        busy={hiding}
        variant="danger"
        onConfirm={() => void confirmHide()}
        onCancel={closeConfirm}
      />

      <CreateChannelDialog open={showCreateChannel} onOpenChange={setShowCreateChannel} />
      <CreateDmDialog open={showCreateDm} onOpenChange={setShowCreateDm} users={dmPeople} currentUserId={currentUserId} />
    </aside>
  );
}

function ConversationRow({
  item,
  active,
  unread,
  online,
  currentUserId,
  time,
  labels,
}: {
  item: ChatListItem;
  active: boolean;
  unread: number;
  online: boolean;
  currentUserId: string;
  time: string;
  labels: { you: string; unknown: string; untitled: string; noMessages: string };
}) {
  const title = item.title ?? (item.kind === "dm" ? labels.unknown : labels.untitled);
  const last = item.lastMessage;
  // Tin của mình → "Bạn: …"; kênh → "Tên: …"; tin riêng của người kia → chỉ nội dung (như Zalo).
  const prefix = !last ? "" : last.authorId === currentUserId ? `${labels.you}: ` : item.kind === "channel" ? `${last.authorName || labels.unknown}: ` : "";
  const hasUnread = unread > 0;
  return (
    <Link
      href={`/chat/${item.id}`}
      aria-current={active ? "page" : undefined}
      data-chat-row={item.kind}
      className={cn(
        "flex items-center gap-3 rounded-lg px-2 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/50",
        active ? "bg-os-soft" : "hover:bg-slate-50",
      )}
    >
      <UserAvatar
        name={title}
        avatarUrl={item.peer?.avatarUrl}
        className={cn(AVATAR_CLASS, getAvatarColor(title))}
      >
        {item.kind === "dm" && <OnlineDot online={online} />}
      </UserAvatar>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[13px] text-slate-800", hasUnread ? "font-semibold" : "font-medium")} title={title}>
            {title}
          </span>
          {time && <span className={cn("shrink-0 text-[11px]", hasUnread ? "font-semibold text-os-accent" : "text-slate-400")}>{time}</span>}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[12px]", hasUnread ? "font-medium text-slate-700" : "text-slate-500", !last && "italic text-slate-400")}>
            {last ? `${prefix}${last.preview}` : labels.noMessages}
          </span>
          {hasUnread && (
            <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}

/** Nút Tạo mới (+) và menu nhỏ: Tin nhắn mới / Tạo kênh. Đóng khi bấm ra ngoài hoặc Esc. */
function NewMenu({ label, items }: { label: string; items: { key: string; label: string; icon: React.ReactNode; onSelect: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        aria-label={label}
        className="flex size-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors hover:bg-os-soft hover:text-os-ink"
      >
        <Plus className="size-4" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-30 w-44 overflow-hidden rounded-lg border border-os-line bg-white py-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50"
            >
              <span className="text-slate-400">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface RowMenuState {
  item: ChatListItem;
  /** Toạ độ màn hình (px) của góc menu: chuột phải → góc trên-trái tại con trỏ; nút ⋯ → góc trên-phải dưới nút (alignRight). */
  x: number;
  y: number;
  alignRight?: boolean;
}

const ROW_MENU_WIDTH = 176;
const ROW_MENU_HEIGHT = 48;

/** Menu nhỏ của 1 dòng hội thoại (chuột phải / nút ⋯): mục Xoá. Portal ra body; đóng khi bấm ra ngoài, Esc, cuộn, đổi cỡ cửa sổ. */
function RowMenu({ state, deleteLabel, onClose, onDelete }: { state: RowMenuState; deleteLabel: string; onClose: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    itemRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (ref.current?.contains(target)) return;
      // Bấm lại đúng nút ⋯ đang mở: để nút tự đóng (không đóng rồi mở lại).
      if (target?.closest?.("[data-chat-row-more][aria-expanded='true']")) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onScroll = () => onClose();
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  const vw = typeof window === "undefined" ? 0 : window.innerWidth;
  const vh = typeof window === "undefined" ? 0 : window.innerHeight;
  const left = Math.max(8, Math.min((state.alignRight ? state.x - ROW_MENU_WIDTH : state.x), vw - ROW_MENU_WIDTH - 8));
  const top = Math.max(8, Math.min(state.y, vh - ROW_MENU_HEIGHT - 8));

  return createPortal(
    <div
      ref={ref}
      role="menu"
      style={{ left, top, width: ROW_MENU_WIDTH }}
      className="fixed z-50 overflow-hidden rounded-lg border border-os-line bg-white py-1 shadow-lg"
      data-chat-row-menu
    >
      <button
        ref={itemRef}
        type="button"
        role="menuitem"
        onClick={onDelete}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-red-600 hover:bg-red-50 focus-visible:bg-red-50 focus-visible:outline-none"
        data-chat-row-delete
      >
        <Trash2 className="size-4" aria-hidden />
        {deleteLabel}
      </button>
    </div>,
    document.body,
  );
}
