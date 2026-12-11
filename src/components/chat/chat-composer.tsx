"use client";

import { useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type KeyboardEvent } from "react";
import { Send, Smile, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAT_MAX_ATTACHMENTS } from "@/lib/chat-attachments";
import { cn } from "@/lib/utils";
import { getAvatarColor, getInitial } from "@/components/chat/chat-format";
import { UserAvatar } from "@/components/ui/user-avatar";
import { AttachmentTray } from "@/components/chat/attachments/attachment-tray";
import { AttachButton, COMPOSER_ICON_BUTTON, filesFromPaste } from "@/components/chat/attachments/composer-attach";
import type { ChatUploads, PendingUpload } from "@/components/chat/attachments/use-chat-uploads";
import { EmojiPicker } from "@/components/chat/emoji-picker";
import { mentionQuery, searchMentionUsers } from "@/components/chat/chat-mentions";
import { useTranslations } from "next-intl";

// Ô soạn tin (kênh / thread): chữ + @nhắc tên (kênh) + emoji (chèn tại con trỏ) + tệp đính kèm (📎, dán ảnh; kéo thả do FileDropZone bao ngoài).
// Gửi được khi có chữ HOẶC tệp, và không còn tệp nào đang tải.

interface MentionUser {
  id: string;
  name: string | null;
  avatarUrl?: string | null;
}

interface ChatComposerProps {
  uploads: ChatUploads;
  placeholder: string;
  currentUserId: string;
  /** false → gửi lỗi: chữ quay lại ô soạn, tệp đã tải bị xoá khỏi kho (best-effort). */
  onSend: (content: string, files: PendingUpload[]) => Promise<boolean>;
  /** Gợi ý @nhắc tên; bỏ trống → không có autocomplete (ô trả lời thread). */
  mentionUsers?: MentionUser[];
  /** Kênh nhóm (không phải tin nhắn riêng): gợi ý thêm "@all" — nhắc mọi thành viên kênh (desktop-notify-rules mentionsAll). */
  mentionAll?: boolean;
  variant?: "main" | "thread";
  /** Chữ to hơn, giãn cao hơn khi gõ dài (chat Marketing). */
  large?: boolean;
}

const AUTO_HEIGHT = { fieldSizing: "content" } as CSSProperties;

export function ChatComposer({ uploads, placeholder, currentUserId, onSend, mentionUsers, mentionAll = false, variant = "main", large = false }: ChatComposerProps) {
  const t = useTranslations("components.chat.chatComposer");
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [showMentions, setShowMentions] = useState(false);
  const [mentionSearch, setMentionSearch] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  /** Vị trí con trỏ cần đặt lại sau khi chèn emoji — áp dụng khi React đã ghi value mới vào ô. */
  const pendingCaret = useRef<number | null>(null);
  const isMain = variant === "main";

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const input = inputRef.current;
    if (caret === null || !input) return;
    pendingCaret.current = null;
    input.focus();
    input.setSelectionRange(caret, caret);
  }, [value]);

  const filteredMentionUsers = searchMentionUsers(
    (mentionUsers ?? []).filter((u) => u.id !== currentUserId),
    mentionSearch,
  );
  // "@a", "@al", "@all" (hoặc chỉ "@") → dòng "@all" đứng đầu gợi ý.
  const showAllOption = mentionAll && "all".startsWith(mentionSearch.toLowerCase());
  const hasText = value.trim().length > 0;
  const canSend = (hasText || uploads.items.length > 0) && !uploads.uploading && !sending;

  async function submit() {
    if (!canSend) return;
    const content = value.trim();
    const files = uploads.take();
    if (!content && files.length === 0) return;
    setSending(true);
    setValue("");
    setShowMentions(false);
    try {
      const ok = await onSend(content, files);
      if (!ok) {
        setValue((current) => current || content);
        uploads.discard(files);
      }
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  function insertMention(user: MentionUser | "all") {
    const cursorPos = inputRef.current?.selectionStart ?? value.length;
    const textBeforeCursor = value.slice(0, cursorPos);
    const textAfterCursor = value.slice(cursorPos);
    const atIndex = textBeforeCursor.lastIndexOf("@");
    const token = user === "all" ? "all" : user.name;
    setValue(textBeforeCursor.slice(0, atIndex) + `@${token} ` + textAfterCursor);
    setShowMentions(false);
    inputRef.current?.focus();
  }

  // Chèn emoji vào chỗ con trỏ / thay đoạn đang bôi đen (ô soạn giữ selection khi mất focus), con trỏ đứng sau emoji.
  function insertEmoji(emoji: string) {
    const input = inputRef.current;
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? start;
    pendingCaret.current = start + emoji.length;
    setValue(value.slice(0, start) + emoji + value.slice(end));
    setShowMentions(false);
    setEmojiOpen(false);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (showMentions) {
      if (e.key === "Escape") {
        setShowMentions(false);
        return;
      }
      if (e.key === "Enter" && filteredMentionUsers.length > 0) {
        e.preventDefault();
        insertMention(filteredMentionUsers[0]);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  }

  // @mention detection
  function handleChange(e: ChangeEvent<HTMLTextAreaElement>) {
    const val = e.target.value;
    setValue(val);
    if (!mentionUsers) return;
    const query = mentionQuery(val.slice(0, e.target.selectionStart));
    setShowMentions(query !== null);
    if (query !== null) setMentionSearch(query);
  }

  const sendTitle = uploads.uploading ? t("choTaiTepXong") : t("gui");
  return (
    <div className={cn("shrink-0 border-t border-slate-200 bg-white", isMain ? "p-2.5 sm:p-3" : "p-3")}>
      <div className="relative">
        {showMentions && (filteredMentionUsers.length > 0 || showAllOption) && (
          <div className="absolute bottom-full left-0 z-20 mb-1 w-64 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="max-h-48 overflow-y-auto py-1">
              {showAllOption && (
                <button
                  onClick={() => insertMention("all")}
                  className="flex w-full items-center gap-2 border-b border-slate-100 px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-amber-50"
                >
                  <span className="flex size-5 shrink-0 items-center justify-center rounded bg-amber-500 text-white">
                    <Users className="size-3" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="font-semibold">{t("all")}</span>
                    <span className="ml-1 text-[11px] text-slate-500">{t("nhacTatCaThanhVien")}</span>
                  </span>
                </button>
              )}
              {filteredMentionUsers.slice(0, 8).map((user) => (
                <button
                  key={user.id}
                  onClick={() => insertMention(user)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-[13px] text-slate-700 hover:bg-blue-50"
                >
                  <UserAvatar
                    name={user.name}
                    avatarUrl={user.avatarUrl}
                    initials={getInitial(user.name)}
                    className={`flex size-5 items-center justify-center rounded text-[10px] font-bold text-white ${getAvatarColor(user.name)}`}
                  />
                  {user.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <AttachmentTray uploads={uploads} />

        <div
          className={cn(
            "flex items-end gap-1.5 border border-slate-200 bg-slate-50/50 py-2 pl-1.5 pr-3 transition-colors focus-within:border-blue-300 focus-within:bg-white",
            isMain ? "rounded-xl focus-within:ring-2 focus-within:ring-blue-100" : "rounded-lg",
          )}
        >
          <AttachButton onFiles={uploads.addFiles} disabled={uploads.items.length >= CHAT_MAX_ATTACHMENTS} className="-my-1" />
          <button
            ref={emojiButtonRef}
            type="button"
            onClick={() => setEmojiOpen((open) => !open)}
            aria-label={t("chenEmoji")}
            aria-haspopup="dialog"
            aria-expanded={emojiOpen}
            title={t("chenEmoji")}
            className={cn(COMPOSER_ICON_BUTTON, "-my-1", emojiOpen && "bg-slate-200/70 text-slate-700")}
          >
            <Smile className="size-4" />
          </button>
          {emojiOpen && <EmojiPicker anchorRef={emojiButtonRef} onSelect={insertEmoji} onClose={() => setEmojiOpen(false)} />}
          <textarea
            ref={inputRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onPaste={(e) => {
              if (e.clipboardData.getData("text/plain")) return; // dán chữ (kể cả từ Excel kèm ảnh) → như thường
              const files = filesFromPaste(e);
              if (files.length === 0) return;
              e.preventDefault();
              uploads.addFiles(files);
            }}
            placeholder={placeholder}
            rows={1}
            className={cn(
              "flex-1 resize-none bg-transparent text-slate-800 outline-none placeholder:text-slate-400",
              large ? "max-h-60 min-h-[24px] text-[14px] leading-relaxed" : "max-h-32 min-h-[20px] text-[13px]",
            )}
            style={AUTO_HEIGHT}
          />
          <Button
            size="icon-xs"
            onClick={() => void submit()}
            disabled={!canSend}
            aria-label={t("guiTinNhan")}
            title={sendTitle}
            className={`shrink-0 transition-colors ${
              canSend ? "bg-blue-600 text-white hover:bg-blue-700" : "bg-slate-200 text-slate-400"
            }`}
          >
            <Send className="size-3.5" />
          </Button>
        </div>
        {isMain && (
          <p className="mt-1 hidden text-[10px] text-slate-400 sm:block">
            <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-px text-[10px]">{t("enter")}</kbd> {t("guiB")}
            <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-px text-[10px]">{t("shiftEnter")}</kbd> {t("xuongDong")}
            <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-px text-[10px]">@</kbd> {t("nhacTenKeoThaDan")}
          </p>
        )}
      </div>
    </div>
  );
}
