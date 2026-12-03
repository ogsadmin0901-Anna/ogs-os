"use client";

import { X } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { Message } from "@/components/chat/chat-message-merge";
import { formatTime, getAvatarColor, getInitial, MessageText } from "@/components/chat/chat-format";
import { ReactionBar } from "@/components/chat/reaction-bar";
import { ChatComposer } from "@/components/chat/chat-composer";
import { MessageAttachments } from "@/components/chat/attachments/message-attachments";
import { FileDropZone } from "@/components/chat/attachments/composer-attach";
import { useChatUploads, type PendingUpload } from "@/components/chat/attachments/use-chat-uploads";

// Khung thread bên phải (≥ sm) / phủ toàn khung chat (điện thoại). Có khay tệp riêng: đóng thread → tệp chưa gửi bị huỷ.

interface ThreadPanelProps {
  channelId: string;
  channelName: string;
  parent: Message | null;
  replies: Message[];
  loading: boolean;
  currentUserId: string;
  onClose: () => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onSend: (content: string, files: PendingUpload[]) => Promise<boolean>;
}

function ThreadMessage({ message, currentUserId, onToggleReaction }: { message: Message; currentUserId: string; onToggleReaction: (id: string, emoji: string) => void }) {
  return (
    <div className="flex gap-2">
      <UserCardTrigger userId={message.authorId} name={message.author.name} className="shrink-0 self-start rounded-lg">
        <UserAvatar
          name={message.author.name}
          avatarUrl={message.author.avatarUrl}
          initials={getInitial(message.author.name)}
          className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white ${getAvatarColor(message.author.name)}`}
        />
      </UserCardTrigger>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <UserCardTrigger userId={message.authorId} name={message.author.name} className="rounded">
            <span className="text-[13px] font-semibold text-slate-900 hover:underline">{message.author.name ?? "Unknown"}</span>
          </UserCardTrigger>
          <span className="text-[11px] text-slate-400">{formatTime(message.createdAt)}</span>
          {message.editedAt && <span className="text-[10px] text-slate-400">(đã sửa)</span>}
        </div>
        <MessageText content={message.content} />
        <MessageAttachments attachments={message.attachments} />
        <ReactionBar message={message} currentUserId={currentUserId} onToggle={(e) => onToggleReaction(message.id, e)} />
      </div>
    </div>
  );
}

export function ThreadPanel({ channelId, channelName, parent, replies, loading, currentUserId, onClose, onToggleReaction, onSend }: ThreadPanelProps) {
  const uploads = useChatUploads(channelId);
  return (
    <FileDropZone
      onFiles={uploads.addFiles}
      label="Thả tệp để trả lời trong thread"
      className="flex w-full shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white max-sm:absolute max-sm:inset-0 max-sm:z-20 sm:w-[380px]"
    >
      <aside className="flex min-h-0 flex-1 flex-col" aria-label="Thread">
        <div className="flex h-12 items-center justify-between border-b border-slate-200 px-4">
          <div>
            <h3 className="text-[14px] font-semibold text-slate-900">Thread</h3>
            <p className="text-[11px] text-slate-400">in #{channelName}</p>
          </div>
          <button
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            title="Close thread"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {loading && <div className="text-center text-[12px] text-slate-400">Loading…</div>}
          {!loading && parent && (
            <>
              <div className="pb-3">
                <ThreadMessage message={parent} currentUserId={currentUserId} onToggleReaction={onToggleReaction} />
              </div>
              <div className="mb-2 flex items-center gap-2">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] text-slate-400">
                  {replies.length} {replies.length === 1 ? "reply" : "replies"}
                </span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              {replies.map((rep) => (
                <div key={rep.id} className="group py-1.5">
                  <ThreadMessage message={rep} currentUserId={currentUserId} onToggleReaction={onToggleReaction} />
                </div>
              ))}
            </>
          )}
        </div>
        <ChatComposer uploads={uploads} placeholder="Reply in thread…" currentUserId={currentUserId} onSend={onSend} variant="thread" />
      </aside>
    </FileDropZone>
  );
}
