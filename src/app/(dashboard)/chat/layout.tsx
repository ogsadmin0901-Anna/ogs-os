import { auth } from "@/lib/auth";
import { getChannels, getChatIssueKeys, getOnlineUsers, getUnreadCounts } from "@/actions/chat";
import { ChatChannelNav, type ChatNavChannel } from "@/components/chat/chat-channel-nav";
import { ChatIssueKeysProvider } from "@/components/chat/chat-locale";
import { loadLastMessagePreviews } from "@/lib/chat/chat-last-messages";

/**
 * 09 Chat trong khung Mockup V3 (OGS-71): khối trắng bo góc dưới banner, cao bằng phần còn lại của màn hình (MainContent dựng
 * cột flex cho /chat) — cột trái là danh sách kênh + tin nhắn riêng (trước nằm ở sidebar), cột phải là kênh đang mở.
 * OGS-225: cột trái là danh sách hội thoại kiểu Zalo (kênh + tin nhắn riêng gộp 1 danh sách, kèm tin cuối) — tin cuối nạp sau getChannels.
 * Danh sách tin nhắn tự cuộn bên trong (flex-1 overflow-y-auto) nên khung phải có chiều cao giới hạn — min-h-0 ở mọi cấp.
 */
export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const [channels, unreadCounts, onlineUsers, issueKeys] = await Promise.all([
    getChannels().catch(() => []),
    getUnreadCounts().catch(() => ({})),
    getOnlineUsers().catch(() => []),
    // Mã space có thật — mã việc "<MÃ>-<số>" trong tin thành link (OGS-37).
    getChatIssueKeys().catch(() => []),
  ]);
  const lastMessages = await loadLastMessagePreviews(channels.map((c) => c.id)).catch(() => ({}));
  return (
    <ChatIssueKeysProvider keys={issueKeys}>
    <div className="flex min-h-0 flex-1 overflow-hidden rounded-[10px] border border-os-line bg-white shadow-none">
      <ChatChannelNav
        currentUserId={session?.user?.id ?? ""}
        channels={channels as ChatNavChannel[]}
        unreadCounts={unreadCounts as Record<string, number>}
        lastMessages={lastMessages}
        onlineUsers={onlineUsers.map((u) => ({ id: u.id, name: u.name ?? "", role: u.role ?? "", online: u.online, avatarUrl: u.avatarUrl }))}
      />
      <div className="flex min-h-0 min-w-0 flex-1">{children}</div>
    </div>
    </ChatIssueKeysProvider>
  );
}
