import dynamic from "next/dynamic";
import { auth } from "@/lib/auth";
import { getChannel, getChatUsers, getMessages } from "@/actions/chat";
import { redirect, notFound } from "next/navigation";
import { channelExists } from "@/lib/chat-access";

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

  const [channel, messages, users] = await Promise.all([
    getChannel(channelId),
    getMessages(channelId),
    getChatUsers(),
  ]);

  if (!channel) notFound();

  // For DM, get the other user's name
  const isDM = channel.type === "DM";
  const otherUser = isDM ? channel.members.find((m) => m.user.id !== session.user.id)?.user : null;
  const channelName = isDM ? otherUser?.name ?? "Direct Message" : channel.name ?? "Channel";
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
