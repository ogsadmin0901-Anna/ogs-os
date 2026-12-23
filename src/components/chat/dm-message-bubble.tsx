"use client";

import { useRef, useState } from "react";
import { Check, MessageCircle, Pencil, Pin, SmilePlus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { formatTime, getAvatarColor, getInitial, MessageText } from "@/components/chat/chat-format";
import { ReactionBar } from "@/components/chat/reaction-bar";
import { messageActionButton, QuickReactionRow } from "@/components/chat/quick-reaction-row";
import { MessageAttachments } from "@/components/chat/attachments/message-attachments";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { ChoiceBox } from "@/components/chat/choice-box";
import { splitOptions } from "@/lib/agent/chat-options-model";
import { bubbleLayout } from "@/components/chat/dm-bubble-model";
import { PinAssignButtons, type MessageRowProps } from "@/components/chat/message-row";
import { cn } from "@/lib/utils";

// 1 tin trong Tin nhắn riêng, dạng bong bóng kiểu Zalo (OGS-225): tin của mình canh phải, nền màu chính, không avatar; tin người kia canh
// trái, nền xám nhạt, avatar bên trái. Không hiện tên (chat 2 người). Giờ gửi nhỏ ở góc dưới bong bóng. Thanh thao tác (cảm xúc, trả lời
// luồng, sửa, xoá) hiện khi rê chuột / chạm vào tin, nằm sát mép ngoài bong bóng nên không che chữ. Cùng props với dòng tin kênh
// (message-row.tsx) — chat-messages.tsx chọn 1 trong 2 theo loại kênh.

// Chừa chỗ ngoài bong bóng cho thanh thao tác → không tràn ngang. Thanh có tối đa 6 nút (Cảm xúc · Trả lời · Ghim · Giao việc · Sửa · Xoá —
// OGS-225): màn rộng xếp 1 hàng (≈ 10rem; tin người kia ≤ 5 nút + avatar ≈ 11.25rem), điện thoại xếp lưới 3 cột (≈ 5.25rem) để bong bóng
// không bị bóp hẹp.
const OWN_MAX = "max-w-[min(75%,calc(100%_-_5.5rem))] sm:max-w-[min(75%,calc(100%_-_10.25rem))]";
const OTHER_MAX = "max-w-[min(75%,calc(100%_-_7.75rem))] sm:max-w-[min(75%,calc(100%_-_11.25rem))]";
const TOOLBAR =
  "absolute z-10 grid grid-cols-3 gap-0.5 rounded-md border border-slate-200 bg-white px-0.5 py-0.5 shadow-sm sm:flex sm:items-center";

export function DmMessageBubble(props: MessageRowProps) {
  const t = useTranslations("components.chat.messageRow");
  const { msg, currentUserId, hovered, editing, editContent } = props;
  const { side, showAvatar } = bubbleLayout(msg.authorId, currentUserId);
  const own = side === "right";
  const [fullPickerOpen, setFullPickerOpen] = useState(false);
  const reactButtonRef = useRef<HTMLButtonElement>(null);
  const showActions = (hovered || fullPickerOpen) && !editing;
  const quick = props.choice ? splitOptions(msg.content) : { text: msg.content, options: [] };
  const hasText = quick.text.length > 0;
  const hasFiles = (msg.attachments?.length ?? 0) > 0;
  // Tệp / ô sửa cần bề ngang để hiện (ảnh, video co theo khung) → cột tin dãn tối đa; bong bóng chữ vẫn ôm sát nội dung.
  const wide = hasFiles || editing || (quick.options.length > 0 && !!props.choice);

  function toggleReactionMenu() {
    if (fullPickerOpen) setFullPickerOpen(false);
    else props.onToggleEmojiPicker();
  }
  function openFullPicker() {
    props.onToggleEmojiPicker();
    setFullPickerOpen(true);
  }

  const time = (
    <span
      className={cn(
        "flex items-center justify-end gap-1 text-[10px] leading-none tabular-nums",
        own ? "text-primary-foreground/75" : "text-slate-500",
      )}
    >
      {msg.pinnedAt && <Pin className="size-2.5" aria-label={t("pinned")} />}
      {msg.editedAt && <span>{t("daSua")}</span>}
      <span>{formatTime(msg.createdAt)}</span>
    </span>
  );

  // Thanh thao tác: có chữ → sát mép ngoài bong bóng (mình: bên trái, người kia: bên phải), giữa theo chiều dọc của dòng đầu;
  // tin chỉ có tệp → góc trên phía ngoài của tệp (đè mép tệp, không có chữ để che).
  const toolbar = showActions && (
    <div
      className={cn(
        TOOLBAR,
        hasText
          ? own
            ? "right-full top-0 mr-1"
            : "left-full top-0 ml-1"
          : own
            ? "-top-3 right-0"
            : "-top-3 left-0",
      )}
    >
      <button
        ref={reactButtonRef}
        onClick={toggleReactionMenu}
        className={messageActionButton}
        title={t("addReaction")}
        aria-label={t("thaCamXuc")}
        aria-expanded={props.emojiPickerOpen || fullPickerOpen}
      >
        <SmilePlus className="size-3" />
      </button>
      <button onClick={props.onOpenThread} className={messageActionButton} title={t("replyInThread")} aria-label={t("replyInThread")}>
        <MessageCircle className="size-3" />
      </button>
      <PinAssignButtons msg={msg} onTogglePin={props.onTogglePin} onAssignTask={props.onAssignTask} />
      {own && (
        <button onClick={props.onStartEdit} className={messageActionButton} title={t("edit")} aria-label={t("edit")}>
          <Pencil className="size-3" />
        </button>
      )}
      {(own || props.canModerate) && (
        <button
          onClick={props.onDelete}
          className="flex size-6 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-500"
          title={t("delete")}
          aria-label={t("delete")}
        >
          <Trash2 className="size-3" />
        </button>
      )}
    </div>
  );

  return (
    <div
      className={cn("group relative flex gap-2 px-1 py-1", own ? "justify-end" : "justify-start")}
      data-bubble-side={side}
      onMouseEnter={() => props.onHover(msg.id)}
      onMouseLeave={() => props.onHover(null)}
    >
      {showAvatar && (
        <UserCardTrigger userId={msg.authorId} name={msg.author.name} className="mt-0.5 shrink-0 self-start rounded-lg">
          <UserAvatar
            name={msg.author.name}
            avatarUrl={msg.author.avatarUrl}
            initials={getInitial(msg.author.name)}
            className={`flex size-7 sm:size-8 shrink-0 items-center justify-center rounded-lg text-[11px] sm:text-[12px] font-bold text-white ${getAvatarColor(msg.author.name)}`}
          />
        </UserCardTrigger>
      )}

      <div className={cn("relative flex min-w-0 flex-col", own ? `items-end ${OWN_MAX}` : `items-start ${OTHER_MAX}`, wide && "w-full")}>
        {editing ? (
          <div className="w-full">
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
            <div className={cn("mt-1 flex gap-1", own && "justify-end")}>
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
          hasText && (
            <div className="relative max-w-full">
              <div
                className={cn(
                  "min-w-0 rounded-2xl px-3 py-1.5 [overflow-wrap:anywhere]",
                  own ? "rounded-tr-md bg-primary text-primary-foreground" : "rounded-tl-md bg-slate-100 text-slate-800",
                )}
              >
                <MessageText
                  content={quick.text}
                  tone={own ? "onPrimary" : "default"}
                  className="whitespace-pre-wrap text-[13px] leading-relaxed"
                />
                <div className="mt-0.5">{time}</div>
              </div>
              {toolbar}
            </div>
          )
        )}
        {!editing && quick.options.length > 0 && props.choice && (
          <ChoiceBox
            name={`choice-${msg.id}`}
            options={quick.options}
            answer={props.choice.state === "answered" ? props.choice.answer : undefined}
            onSend={props.onQuickReply}
          />
        )}
        <MessageAttachments attachments={msg.attachments} align={own ? "end" : "start"} />
        {/* Tin chỉ có tệp: giờ gửi nằm ngay dưới tệp. */}
        {!hasText && !editing && (
          <span className="mt-1 flex items-center gap-1 text-[10px] leading-none text-slate-500 tabular-nums">
            {msg.pinnedAt && <Pin className="size-2.5" aria-label={t("pinned")} />}
            {formatTime(msg.createdAt)}
          </span>
        )}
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
        {!hasText && toolbar}
      </div>

      {/* Hàng emoji nhanh gắn theo cả dòng tin (không theo nút 😊) để luôn nằm gọn trong khung chat, kể cả bong bóng ngắn / dài. */}
      {showActions && props.emojiPickerOpen && (
        <div className={cn("absolute bottom-full z-20 pb-1", own ? "right-1" : "left-1")}>
          <QuickReactionRow onPick={props.onToggleReaction} onMore={openFullPicker} />
        </div>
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
  );
}
