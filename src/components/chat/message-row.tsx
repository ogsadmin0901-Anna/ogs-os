"use client";

import { useRef, useState } from "react";
import { Check, ClipboardPlus, MessageCircle, Pencil, Pin, PinOff, SmilePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { Message } from "@/components/chat/chat-message-merge";
import { formatTime, getAvatarColor, getInitial, MessageText } from "@/components/chat/chat-format";
import { ReactionBar } from "@/components/chat/reaction-bar";
import { messageActionButton as actionButton, QuickReactionRow } from "@/components/chat/quick-reaction-row";
import { MessageAttachments } from "@/components/chat/attachments/message-attachments";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { splitOptions } from "@/lib/agent/chat-options-model";
import { ChoiceBox } from "@/components/chat/choice-box";
import { useTranslations } from "next-intl";

// 1 tin nhắn cấp kênh: avatar, tên, giờ, nội dung / ô sửa, tệp đính kèm, reaction, số trả lời, thanh thao tác khi hover.
// Thả cảm xúc: hàng emoji nhanh (trạng thái do chat-messages giữ) + nút "+" mở bộ emoji đầy đủ (trạng thái cục bộ).
// Thanh thao tác (OGS-225): Cảm xúc · Trả lời · Ghim · Giao việc · Sửa · Xoá (MessageActionButtons — dùng chung với bong bóng chat riêng).

export interface MessageRowProps {
  msg: Message;
  currentUserId: string;
  /** chat.manage — được xoá tin của người khác (sửa vẫn chỉ tác giả). */
  canModerate: boolean;
  hovered: boolean;
  onHover: (id: string | null) => void;
  editing: boolean;
  editContent: string;
  onEditContentChange: (value: string) => void;
  onStartEdit: () => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  emojiPickerOpen: boolean;
  onToggleEmojiPicker: () => void;
  onToggleReaction: (emoji: string) => void;
  onOpenThread: () => void;
  onDelete: () => void;
  /** Ghim / bỏ ghim ở thanh đầu kênh (OGS-225). Không truyền (tin đang gửi) → ẩn nút. Trạng thái lấy từ `msg.pinnedAt`. */
  onTogglePin?: () => void;
  /** Mở form Giao việc điền sẵn nội dung tin (OGS-225). Không truyền → ẩn nút. */
  onAssignTask?: () => void;
  /**
   * Tin của Agent trong chat riêng có các dòng "▸ …" cuối tin → hộp chọn câu trả lời (choice-box.tsx, chat-options-model.ts).
   * "active" = tin mới nhất, chọn rồi bấm Gửi (`onQuickReply`); chuỗi = câu người đã trả lời ngay sau đó (hộp khoá, tô lựa chọn đã chọn).
   * Không truyền (kênh nhóm, tin của mình) → tin hiện nguyên chữ.
   */
  choice?: { state: "active" } | { state: "answered"; answer: string };
  onQuickReply?: (text: string) => void;
}

export function MessageRow(props: MessageRowProps) {
  const t = useTranslations("components.chat.messageRow");
  const { msg, currentUserId, hovered, editing, editContent } = props;
  const isOwn = msg.authorId === currentUserId;
  const [fullPickerOpen, setFullPickerOpen] = useState(false);
  const reactButtonRef = useRef<HTMLButtonElement>(null);
  // Bộ emoji đầy đủ đang mở → giữ thanh thao tác (nút neo) dù chuột đã rời dòng tin để vào popover.
  const showActions = (hovered || fullPickerOpen) && !editing;
  // Lựa chọn để bấm (chỉ khi được phép trả lời nhanh): chữ của tin bỏ các dòng lựa chọn, nút hiện bên dưới.
  const quick = props.choice ? splitOptions(msg.content) : { text: msg.content, options: [] };

  function toggleReactionMenu() {
    if (fullPickerOpen) setFullPickerOpen(false);
    else props.onToggleEmojiPicker();
  }

  function openFullPicker() {
    props.onToggleEmojiPicker(); // đóng hàng emoji nhanh, bộ đầy đủ neo vào nút 😊+
    setFullPickerOpen(true);
  }
  return (
    <div
      className="group relative rounded-md px-2 py-1 hover:bg-slate-50"
      onMouseEnter={() => props.onHover(msg.id)}
      onMouseLeave={() => props.onHover(null)}
    >
      <div className="flex gap-2 sm:gap-2.5">
        <UserCardTrigger userId={msg.authorId} name={msg.author.name} className="mt-0.5 shrink-0 self-start rounded-lg">
          <UserAvatar
            name={msg.author.name}
            avatarUrl={msg.author.avatarUrl}
            initials={getInitial(msg.author.name)}
            className={`flex size-7 sm:size-8 shrink-0 items-center justify-center rounded-lg text-[11px] sm:text-[12px] font-bold text-white ${getAvatarColor(msg.author.name)}`}
          />
        </UserCardTrigger>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <UserCardTrigger userId={msg.authorId} name={msg.author.name} className="rounded">
              <span className="text-[13px] font-semibold text-slate-900 hover:underline">{msg.author.name ?? t("unknown")}</span>
            </UserCardTrigger>
            <span className="text-[11px] text-slate-400">{formatTime(msg.createdAt)}</span>
            {msg.editedAt && <span className="text-[10px] text-slate-400">{t("daSua")}</span>}
            {msg.pinnedAt && (
              <span className="flex items-center gap-0.5 self-center text-[10px] font-medium text-amber-600">
                <Pin className="size-2.5" aria-hidden />
                {t("pinned")}
              </span>
            )}
          </div>
          {editing ? (
            <div className="mt-1">
              <textarea
                value={editContent}
                onChange={(e) => props.onEditContentChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    props.onSaveEdit();
                  }
                  if (e.key === "Escape") props.onCancelEdit();
                }}
                className="min-h-[36px] w-full resize-none rounded-md border border-blue-300 bg-blue-50/50 px-2.5 py-1.5 text-[13px] text-slate-800 outline-none focus:ring-2 focus:ring-blue-200"
                autoFocus
              />
              <div className="mt-1 flex gap-1">
                <Button size="xs" onClick={props.onSaveEdit}>
                  <Check className="size-3" data-icon="inline-start" />
                  {t("save")}
                </Button>
                <Button variant="ghost" size="xs" onClick={props.onCancelEdit}>
                  {t("cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <MessageText content={quick.text} />
          )}
          {!editing && quick.options.length > 0 && props.choice && (
            <ChoiceBox
              name={`choice-${msg.id}`}
              options={quick.options}
              answer={props.choice.state === "answered" ? props.choice.answer : undefined}
              onSend={props.onQuickReply}
            />
          )}
          <MessageAttachments attachments={msg.attachments} />
          <ReactionBar message={msg} currentUserId={currentUserId} onToggle={props.onToggleReaction} />
          {msg._count.replies > 0 && (
            <button
              onClick={props.onOpenThread}
              className="mt-1 flex items-center gap-1 rounded px-1 text-[12px] font-medium text-blue-600 hover:bg-blue-50 hover:text-blue-700"
            >
              <MessageCircle className="size-3" />
              {msg._count.replies} {msg._count.replies === 1 ? t("reply") : t("replies")}
            </button>
          )}
        </div>
      </div>

      {/* Hover actions */}
      {showActions && (
        <div className="absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-0.5 py-0.5 shadow-sm">
          <div className="relative">
            <button
              ref={reactButtonRef}
              onClick={toggleReactionMenu}
              className={actionButton}
              title={t("addReaction")}
              aria-label={t("thaCamXuc")}
              aria-expanded={props.emojiPickerOpen || fullPickerOpen}
            >
              <SmilePlus className="size-3" />
            </button>
            {props.emojiPickerOpen && (
              <QuickReactionRow
                className="absolute bottom-full right-0 z-20 mb-1"
                onPick={props.onToggleReaction}
                onMore={openFullPicker}
              />
            )}
            {fullPickerOpen && (
              <EmojiPicker
                anchorRef={reactButtonRef}
                label={t("thaCamXuc")}
                onSelect={(emoji) => {
                  setFullPickerOpen(false);
                  props.onToggleReaction(emoji);
                }}
                onClose={() => setFullPickerOpen(false)}
              />
            )}
          </div>
          <button onClick={props.onOpenThread} className={actionButton} title={t("replyInThread")}>
            <MessageCircle className="size-3" />
          </button>
          <PinAssignButtons msg={msg} onTogglePin={props.onTogglePin} onAssignTask={props.onAssignTask} />
          {/* Edit — author only; delete — author or moderator (chat.manage) */}
          {isOwn && (
            <button onClick={props.onStartEdit} className={actionButton} title={t("edit")}>
              <Pencil className="size-3" />
            </button>
          )}
          {(isOwn || props.canModerate) && (
            <button
              onClick={props.onDelete}
              className="flex size-6 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-500"
              title={t("delete")}
            >
              <Trash2 className="size-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Nút Ghim / Bỏ ghim + Giao việc trên thanh thao tác của tin (OGS-225) — dùng chung dòng tin kênh và bong bóng chat riêng. */
export function PinAssignButtons({
  msg,
  onTogglePin,
  onAssignTask,
}: {
  msg: Message;
  onTogglePin?: () => void;
  onAssignTask?: () => void;
}) {
  const t = useTranslations("components.chat.messageRow");
  const pinned = !!msg.pinnedAt;
  return (
    <>
      {onTogglePin && (
        <button
          onClick={onTogglePin}
          className={actionButton}
          title={pinned ? t("unpin") : t("pin")}
          aria-label={pinned ? t("unpin") : t("pin")}
          aria-pressed={pinned}
        >
          {pinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}
        </button>
      )}
      {onAssignTask && (
        <button onClick={onAssignTask} className={actionButton} title={t("assignTask")} aria-label={t("assignTask")}>
          <ClipboardPlus className="size-3" />
        </button>
      )}
    </>
  );
}
