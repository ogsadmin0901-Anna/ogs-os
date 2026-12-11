import dynamic from "next/dynamic";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getChannel, getChatUsers, getMessages } from "@/actions/chat";
import { redirect, notFound } from "next/navigation";
import { canAccessChannel, channelExists } from "@/lib/chat-access";
import { requireAuth } from "@/lib/require-auth";
import { ChatNoAccess } from "@/components/chat/chat-no-access";

const ChatMessages = dynamic(() => import("@/components/chat/chat-messages").then((m) => m.ChatMessages), {
  loading: () => <div className="flex-1 animate-pulse bg-slate-50" />,
});

export default async function ChatChannelPage({
  params,
}: {
  params: Promise<{ channelId: string }>;
}) {
  const { channelId } = await params;
  const session = await auth();
  if (!session?.user) redirect("/login");
  // Nhóm đã bị xoá (link cũ, trang làm mới sau khi xoá…) → về /chat, không rơi vào màn lỗi (EXC-1562).
  if (!(await channelExists(channelId))) redirect("/chat");
  // Mở thẳng link kênh không có quyền (vd kênh dự án Riêng tư — OGS-37) → báo không có quyền, không rơi vào màn lỗi.
  if (!(await canAccessChannel(channelId, await requireAuth()))) return <ChatNoAccess />;

  const [channel, messages, users] = await Promise.all([
    getChannel(channelId),
    getMessages(channelId),
    getChatUsers(),
  ]);

  if (!channel) notFound();

  // For DM, get the other user's name
  const isDM = channel.type === "DM";
  const otherUser = isDM ? channel.members.find((m) => m.user.id !== session.user.id)?.user : null;
  const t = await getTranslations("app.dashboard.chat.channelIdPage");
  const channelName = isDM ? otherUser?.name ?? t("tinNhanRieng") : channel.name ?? t("kenh");
  // Ảnh của người đang chat (JWT không mang ảnh) — cho tin vừa gửi hiện đúng avatar ngay, không phải F5.
  const me = users.find((u) => u.id === session.user.id);

  return (
    <ChatMessages
      channelId={channelId}
      channelName={channelName}
      channelDescription={channel.description ?? undefined}
      channelType={channel.type}
      memberCount={channel.members.length}
      initialMessages={messages}
      users={users}
      currentUserId={session.user.id}
      currentUserName={me?.name ?? session.user.name ?? ""}
      currentUserAvatarUrl={me?.avatarUrl ?? null}
      channel={channel}
      canModerate={channel.canModerate}
    />
  );
}
