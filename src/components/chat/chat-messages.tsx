"use client";

import { useState, useRef, useEffect, useCallback, Fragment } from "react";
import { MessageCircle } from "lucide-react";
import {
  sendMessage,
  editMessage,
  deleteMessage,
  toggleReaction,
  getThreadMessages,
} from "@/actions/chat";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { sortMessages, type Message } from "@/components/chat/chat-message-merge";
import { useChannelRealtime } from "@/components/chat/use-channel-realtime";
import { TypingIndicator, useChannelTyping } from "./typing-indicator";
import { useMarkChannelRead } from "@/components/chat/use-mark-channel-read";
import { formatDateLabel, getDateKey } from "@/components/chat/chat-format";
import { ChatHeader, type ChatHeaderChannel } from "@/components/chat/chat-header";
import { MessageRow } from "@/components/chat/message-row";
import { DmMessageBubble } from "@/components/chat/dm-message-bubble";
import { usesBubbles } from "@/components/chat/dm-bubble-model";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ThreadPanel } from "@/components/chat/thread-panel";
import { FileDropZone } from "@/components/chat/attachments/composer-attach";
import {
  pendingToSendInput,
  pendingToView,
  useChatUploads,
  type PendingUpload,
} from "@/components/chat/attachments/use-chat-uploads";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

interface ActiveChannel extends ChatHeaderChannel {
  id: string;
  name: string | null;
  description: string | null;
  type: "PUBLIC" | "PRIVATE" | "DM";
  createdAt: Date;
  updatedAt: Date;
  createdBy: { id: string; name: string | null } | null;
}

interface User {
  id: string;
  name: string | null;
  avatarUrl?: string | null;
}

interface ChatMessagesProps {
  channelId: string;
  channelName: string;
  channelDescription?: string;
  channelType: string;
  memberCount: number;
  initialMessages: Message[];
  currentUserId: string;
  currentUserName: string;
  /** Ảnh đại diện của người đang chat — gắn vào tin gửi lạc quan (không có → avatar chữ tới khi tải lại). */
  currentUserAvatarUrl?: string | null;
  users: User[];
  channel?: ActiveChannel;
  /** chat.manage (server tính ở getChannel) — xoá tin của người khác, gỡ thành viên mọi kênh. */
  canModerate?: boolean;
  /** Ô gõ to (chat tổng Marketing). */
  largeComposer?: boolean;
}

export function ChatMessages({
  channelId,
  channelName,
  channelDescription,
  channelType,
  memberCount,
  initialMessages,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl = null,
  users,
  channel,
  canModerate = false,
  largeComposer = false,
}: ChatMessagesProps) {
  const t = useTranslations("components.chat.chatMessages");
  const [messages, setMessages] = useState<Message[]>(() => sortMessages(initialMessages));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [emojiPickerFor, setEmojiPickerFor] = useState<string | null>(null);
  const [threadParentId, setThreadParentId] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<Message[]>([]);
  const [threadParent, setThreadParent] = useState<Message | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  // Pending files of the channel composer (the thread panel has its own tray).
  const uploads = useChatUploads(channelId);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  // "<bot> đang soạn…" cuối khung chat (bot báo trong lúc người chờ trả lời).
  const typing = useChannelTyping(channelId, currentUserId);

  useEffect(() => {
    scrollToBottom();
  }, [messages.length, typing.length, scrollToBottom]);

  // ── Mark as read (only what the user could see) ───────
  const markReadDebounced = useMarkChannelRead(channelId);

  // Live sync on the shared realtime stream (one connection per browser):
  // events, own-echo reconciliation, catch-up after reconnects. Replaces the
  // per-view EventSource + "arena-chat" BroadcastChannel.
  const realtime = useChannelRealtime({
    channelId,
    currentUserId,
    initialMessages,
    messages,
    setMessages,
    setThreadMessages,
    setThreadParent,
    threadParentId,
    onIncoming: markReadDebounced,
  });

  /** Optimistic copy of an outgoing message — files show their local previews until the server confirms. */
  function optimistic(id: string, content: string, parentId: string | null, files: PendingUpload[]): Message {
    return {
      id,
      content,
      createdAt: new Date(),
      editedAt: null,
      channelId,
      authorId: currentUserId,
      parentId,
      author: { id: currentUserId, name: currentUserName, role: "", avatarUrl: currentUserAvatarUrl },
      reactions: [],
      attachments: files.map(pendingToView),
      _count: { replies: 0 },
    };
  }

  // Send (composer) — false tells the composer to put the text back and drop the uploaded files.
  async function handleSend(content: string, files: PendingUpload[]): Promise<boolean> {
    const optimisticMsg = optimistic(`temp-${Date.now()}`, content, null, files);
    realtime.beginSend(optimisticMsg);
    setMessages((prev) => [...prev, optimisticMsg]);
    try {
      const result = await sendMessage({ channelId, content, attachments: files.map(pendingToSendInput) });
      realtime.confirmSend(optimisticMsg, { id: result.id, createdAt: result.createdAt, attachments: result.attachments });
      return true;
    } catch (err) {
      realtime.failSend(optimisticMsg.id);
      toast.error(actionErrorMessage(err, t("khongGuiDuocTinNhan")));
      setMessages((prev) => prev.filter((m) => m.id !== optimisticMsg.id));
      return false;
    }
  }

  // ── Reactions ──────────────────────────────────────────
  async function handleToggleReaction(messageId: string, emoji: string) {
    // Optimistic
    const toggleIn = (m: Message): Message => {
      if (m.id !== messageId) return m;
      const existing = m.reactions ?? [];
      const hasIt = existing.some((r) => r.userId === currentUserId && r.emoji === emoji);
      return {
        ...m,
        reactions: hasIt
          ? existing.filter((r) => !(r.userId === currentUserId && r.emoji === emoji))
          : [...existing, { emoji, userId: currentUserId, user: { name: currentUserName } }],
      };
    };
    setMessages((prev) => prev.map(toggleIn));
    setThreadMessages((prev) => prev.map(toggleIn));
    setThreadParent((p) => (p ? toggleIn(p) : p));
    setEmojiPickerFor(null);

    try {
      await toggleReaction(messageId, emoji);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failedToAddReaction")));
    }
  }

  // ── Thread panel ───────────────────────────────────────
  async function openThread(parentId: string) {
    setThreadParentId(parentId);
    setThreadLoading(true);
    try {
      const result = await getThreadMessages(parentId);
      setThreadParent(result.parent as unknown as Message | null);
      setThreadMessages(result.replies as unknown as Message[]);
    } catch {
      toast.error(t("failedToLoadThread"));
    } finally {
      setThreadLoading(false);
    }
  }
  function closeThread() {
    setThreadParentId(null);
    setThreadParent(null);
    setThreadMessages([]);
  }
  async function handleSendThread(content: string, files: PendingUpload[]): Promise<boolean> {
    const parentId = threadParentId;
    if (!parentId) return false;
    const tempId = `tmp-${Date.now()}`;
    const optimisticReply = optimistic(tempId, content, parentId, files);
    realtime.beginSend(optimisticReply);
    setThreadMessages((prev) => [...prev, optimisticReply]);
    setMessages((prev) =>
      prev.map((m) => (m.id === parentId ? { ...m, _count: { replies: m._count.replies + 1 } } : m))
    );
    try {
      const result = await sendMessage({ channelId, content, parentId, attachments: files.map(pendingToSendInput) });
      realtime.confirmSend(optimisticReply, { id: result.id, createdAt: result.createdAt, attachments: result.attachments });
      return true;
    } catch (err) {
      realtime.failSend(tempId);
      toast.error(actionErrorMessage(err, t("khongGuiDuocTraLoi")));
      setThreadMessages((prev) => prev.filter((m) => m.id !== tempId));
      setMessages((prev) =>
        prev.map((m) => (m.id === parentId ? { ...m, _count: { replies: Math.max(0, m._count.replies - 1) } } : m))
      );
      return false;
    }
  }

  // Handle edit — text may be emptied only while the message still carries files.
  async function handleEdit(messageId: string) {
    const content = editContent.trim();
    const hasFiles = (messages.find((m) => m.id === messageId)?.attachments?.length ?? 0) > 0;
    if (!content && !hasFiles) return;

    try {
      const updated = await editMessage(messageId, content);
      const editedAt = updated.editedAt ?? new Date();
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, content, editedAt } : m))
      );
      setEditingId(null);
      setEditContent("");
      toast.success(t("messageEdited"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failedToEditMessage")));
    }
  }

  // Handle delete — called after user confirms (the server also deletes the message's files)
  async function confirmDelete() {
    if (!deleteId) return;
    const messageId = deleteId;
    setDeleteId(null);
    try {
      await deleteMessage(messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      setThreadMessages((prev) => prev.filter((m) => m.id !== messageId));
      toast.success(t("messageDeleted"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failedToDeleteMessage")));
    }
  }

  // Group messages by date
  const locale = useAppLocale();
  const dayLabels = { today: t("homNay"), yesterday: t("homQua") };
  const grouped: { dateKey: string; label: string; messages: Message[] }[] = [];
  for (const msg of messages) {
    const key = getDateKey(msg.createdAt);
    const last = grouped[grouped.length - 1];
    if (last && last.dateKey === key) {
      last.messages.push(msg);
    } else {
      grouped.push({
        dateKey: key,
        label: formatDateLabel(msg.createdAt, locale, dayLabels),
        messages: [msg],
      });
    }
  }

  const isDm = channelType === "DM";
  // Tin nhắn riêng: bong bóng 2 bên kiểu Zalo (OGS-225); kênh giữ dòng tin như cũ.
  const MessageView = usesBubbles(channelType) ? DmMessageBubble : MessageRow;
  // Hộp chọn câu trả lời (choice-box.tsx) cho tin của người kia (Agent) trong chat riêng: tin mới nhất → chọn được; tin cũ → khoá, kèm câu
  // người đã trả lời ngay sau đó ("" = không trả lời).
  const choiceOf = (id: string): { state: "active" } | { state: "answered"; answer: string } | undefined => {
    if (!isDm) return undefined;
    const i = messages.findIndex((m) => m.id === id);
    const msg = messages[i];
    if (!msg || msg.authorId === currentUserId) return undefined;
    const next = messages[i + 1];
    if (!next) return { state: "active" };
    return { state: "answered", answer: next.authorId === currentUserId ? next.content : "" };
  };

  return (
    <div className="relative flex flex-1 overflow-hidden">
    <FileDropZone onFiles={uploads.addFiles} className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <ChatHeader
        channelId={channelId}
        channelName={channelName}
        channelDescription={channelDescription}
        channelType={channelType}
        memberCount={memberCount}
        channel={channel}
        users={users}
        currentUserId={currentUserId}
        canModerate={canModerate}
      />

      {/* Messages Area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-3"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="flex size-12 items-center justify-center rounded-xl bg-slate-100">
              <MessageCircle className="size-5 text-slate-400" />
            </div>
            <h4 className="mt-3 text-[14px] font-semibold text-slate-900">
              {isDm
                ? t("batDauTroChuyenVoi", { channelName })
                : t("chaoMungToi", { value: channelName ?? t("kenhNay") })}
            </h4>
            <p className="mt-1 max-w-sm text-[12px] text-slate-500">
              {isDm
                ? t("guiTinNhanDeBat")
                : t("dayLaKhoiDauCua")}
            </p>
          </div>
        ) : (
          grouped.map((group) => (
            <Fragment key={group.dateKey}>
              {/* Date Divider */}
              <div className="relative my-4 flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                {/* "Today"/"Yesterday" depend on the current date — server and browser may straddle midnight. */}
                <span
                  suppressHydrationWarning
                  className="mx-3 shrink-0 rounded-full border border-slate-200 bg-white px-3 py-0.5 text-[11px] font-medium text-slate-500"
                >
                  {group.label}
                </span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              {/* Messages */}
              {group.messages.map((msg) => (
                <MessageView
                  key={msg.id}
                  choice={choiceOf(msg.id)}
                  onQuickReply={(text) => void handleSend(text, [])}
                  msg={msg}
                  currentUserId={currentUserId}
                  canModerate={canModerate}
                  hovered={hoveredId === msg.id}
                  onHover={setHoveredId}
                  editing={editingId === msg.id}
                  editContent={editContent}
                  onEditContentChange={setEditContent}
                  onStartEdit={() => {
                    setEditingId(msg.id);
                    setEditContent(msg.content);
                  }}
                  onSaveEdit={() => handleEdit(msg.id)}
                  onCancelEdit={() => {
                    setEditingId(null);
                    setEditContent("");
                  }}
                  emojiPickerOpen={emojiPickerFor === msg.id}
                  onToggleEmojiPicker={() => setEmojiPickerFor(emojiPickerFor === msg.id ? null : msg.id)}
                  onToggleReaction={(emoji) => handleToggleReaction(msg.id, emoji)}
                  onOpenThread={() => openThread(msg.id)}
                  onDelete={() => setDeleteId(msg.id)}
                />
              ))}
            </Fragment>
          ))
        )}
        <TypingIndicator entries={typing} />
        <div ref={messagesEndRef} />
      </div>

      <ChatComposer
        uploads={uploads}
        placeholder={t("nhanTinToi", { value: isDm ? channelName : "#" + (channelName ?? t("kenh")) })}
        currentUserId={currentUserId}
        mentionUsers={users}
        mentionAll={!isDm}
        onSend={handleSend}
        large={largeComposer}
      />
    </FileDropZone>

    {threadParentId && (
      <ThreadPanel
        channelId={channelId}
        channelName={channelName}
        parent={threadParent}
        replies={threadMessages}
        loading={threadLoading}
        currentUserId={currentUserId}
        onClose={closeThread}
        onToggleReaction={handleToggleReaction}
        onSend={handleSendThread}
      />
    )}

    <ConfirmDialog
      open={deleteId !== null}
      title={t("deleteMessage")}
      description={t("thisMessageAndItsFiles")}
      confirmLabel={t("delete")}
      variant="danger"
      onConfirm={confirmDelete}
      onCancel={() => setDeleteId(null)}
    />
    </div>
  );
}
