"use client";

import { useId, useState, type KeyboardEvent } from "react";
import dynamic from "next/dynamic";
import { LoaderCircle, Send } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import {
  CALENDAR_COMMENT_MAX,
  canChangeComment,
  formatCommentTime,
  isPendingComment,
  type DiscussionComment,
  type DiscussionThread,
} from "@/lib/calendar-discussion";
import { personColor } from "./calendar-colors";
import { BTN_PRIMARY, BTN_SECONDARY, TEXTAREA_CLASS } from "./calendar-modal";
import { useTranslations } from "next-intl";

// Bình luận trong popup Calendar: ô nhập (văn bản thuần, Ctrl/⌘ + Enter để gửi) + danh sách mới nhất trước.
// Bình luận việc (HTML rich text) hiển thị chỉ đọc qua editor tiptap (schema của editor lọc thẻ / thuộc tính lạ);
// bình luận sự kiện là văn bản thuần. Dữ liệu / ghi: use-calendar-discussion.ts.

/** Editor chỉ đọc — tách khỏi bundle Calendar (tiptap chỉ tải khi popup có nội dung HTML). */
export const RichTextView = dynamic(
  () => import("@/components/rich-text-editor").then((m) => {
    function RichTextView({ value }: { value: string }) {
      return <m.RichTextEditor value={value} readOnly />;
    }
    return RichTextView;
  }),
  { ssr: false, loading: () => <div className="h-5 w-2/3 animate-pulse rounded bg-slate-100" /> },
);

/** OGS-279: ô nhập bình luận 16px trên điện thoại (dưới md) — dưới 16px iPhone tự phóng to màn khi chạm vào ô. */
const COMMENT_TEXTAREA = `${TEXTAREA_CLASS} max-md:text-[16px]`;

const SMALL_ACTION =
  "rounded px-1 text-[12px] font-medium text-slate-500 transition-colors hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

function submitOnShortcut(e: KeyboardEvent<HTMLTextAreaElement>, submit: () => void, cancel?: () => void) {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    submit();
  } else if (e.key === "Escape" && cancel) {
    // Esc huỷ sửa bình luận, không đóng popup (CalendarModal bỏ qua Esc đã preventDefault).
    e.preventDefault();
    cancel();
  }
}

function Composer({ onSubmit }: { onSubmit: (body: string) => Promise<boolean> }) {
  const t = useTranslations("components.spaces.calendar.calendarDiscussionComments");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const inputId = useId();
  const empty = text.trim().length === 0;
  const submit = async () => {
    if (empty || sending) return;
    setSending(true);
    const body = text;
    setText("");
    const ok = await onSubmit(body);
    // Lỗi → trả lại nội dung để gửi lại (bình luận lạc quan đã bị gỡ).
    if (!ok) setText((current) => current || body);
    setSending(false);
  };
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="sr-only">
        {t("vietBinhLuan")}
      </label>
      <textarea
        id={inputId}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => submitOnShortcut(e, () => void submit())}
        rows={2}
        maxLength={CALENDAR_COMMENT_MAX}
        placeholder={t("vietBinhLuan2")}
        className={COMMENT_TEXTAREA}
      />
      <div className="flex items-center gap-2">
        <span className="hidden text-[11px] text-slate-500 sm:inline">{t("ctrlEnterDeGui")}</span>
        {text.length > CALENDAR_COMMENT_MAX - 500 && (
          <span className="text-[11px] tabular-nums text-slate-500">
            {text.length}/{CALENDAR_COMMENT_MAX}
          </span>
        )}
        <button type="button" onClick={() => void submit()} disabled={empty || sending} className={`ml-auto ${BTN_PRIMARY} h-8 px-3`}>
          {sending ? <LoaderCircle size={13} aria-hidden className="animate-spin" /> : <Send size={13} aria-hidden />}
          {t("gui")}
        </button>
      </div>
    </div>
  );
}

interface CommentItemProps {
  comment: DiscussionComment;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (comment: DiscussionComment, body: string) => Promise<boolean>;
  onDelete: (comment: DiscussionComment) => void;
}

function CommentItem({ comment, canEdit, canDelete, onEdit, onDelete }: CommentItemProps) {
  const t = useTranslations("components.spaces.calendar.calendarDiscussionComments");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [confirming, setConfirming] = useState(false);
  const pending = isPendingComment(comment);
  const editId = useId();

  const save = async () => {
    const next = draft.trim();
    if (!next) return;
    setEditing(false);
    if (next !== comment.body) await onEdit(comment, next);
  };
  const cancel = () => {
    setDraft(comment.body);
    setEditing(false);
  };

  return (
    <li data-calendar-comment={comment.id} aria-busy={pending || undefined} className={`flex gap-2.5 py-2.5 ${pending ? "opacity-60" : ""}`}>
      <UserCardTrigger userId={comment.author.id} name={comment.author.name} className="shrink-0 self-start">
        <span aria-hidden className="inline-flex">
          <UserAvatar
            name={comment.author.name}
            avatarUrl={comment.author.avatarUrl}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold ${personColor(comment.author.id).fill}`}
          />
        </span>
      </UserCardTrigger>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <UserCardTrigger userId={comment.author.id} name={comment.author.name} className="min-w-0">
            <span className="truncate text-[13px] font-semibold text-slate-800 hover:underline">{comment.author.name}</span>
          </UserCardTrigger>
          <span className="text-[13px] tabular-nums text-slate-500">{pending ? t("dangGui") : formatCommentTime(comment)}</span>
          {!pending && !editing && (canEdit || canDelete) && (
            <span className="ml-auto flex items-center gap-1">
              {canEdit && (
                <button type="button" onClick={() => setEditing(true)} className={SMALL_ACTION}>
                  {t("sua")}
                </button>
              )}
              {canDelete && (
                <button type="button" onClick={() => setConfirming(true)} className={`${SMALL_ACTION} hover:text-red-600`}>
                  {t("xoa")}
                </button>
              )}
            </span>
          )}
        </div>
        {editing ? (
          <div className="mt-1 space-y-1.5">
            <label htmlFor={editId} className="sr-only">
              {t("suaBinhLuan")}
            </label>
            <textarea
              id={editId}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => submitOnShortcut(e, () => void save(), cancel)}
              rows={2}
              maxLength={CALENDAR_COMMENT_MAX}
              autoFocus
              className={COMMENT_TEXTAREA}
            />
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={cancel} className={`${BTN_SECONDARY} h-8`}>
                {t("huy")}
              </button>
              <button type="button" onClick={() => void save()} disabled={!draft.trim()} className={`${BTN_PRIMARY} h-8 px-3`}>
                {t("luu")}
              </button>
            </div>
          </div>
        ) : comment.format === "html" ? (
          <div className="mt-0.5 min-w-0 break-words text-[15px] text-slate-700">
            <RichTextView value={comment.body} />
          </div>
        ) : (
          <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-700">{comment.body}</p>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("xoaBinhLuan")}
        description={t("binhLuanSeBiXoa")}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onDelete(comment);
        }}
      />
    </li>
  );
}

interface DiscussionCommentsProps {
  thread: DiscussionThread;
  comments: readonly DiscussionComment[];
  onAdd: (body: string) => Promise<boolean>;
  onEdit: (comment: DiscussionComment, body: string) => Promise<boolean>;
  onDelete: (comment: DiscussionComment) => void;
}

export function DiscussionComments({ thread, comments, onAdd, onEdit, onDelete }: DiscussionCommentsProps) {
  const t = useTranslations("components.spaces.calendar.calendarDiscussionComments");
  const viewer = { id: thread.viewerId, canModerate: thread.canModerate };
  return (
    <div className="space-y-2">
      {thread.canComment ? (
        <Composer onSubmit={onAdd} />
      ) : (
        <p className="text-[12px] text-slate-500">{t("banChiXemDuocBinh")}</p>
      )}
      {comments.length === 0 ? (
        <p className="py-1 text-[12px] text-slate-500">{t("chuaCoBinhLuanNao")}</p>
      ) : (
        <ul aria-label={t("danhSachBinhLuan")} className="divide-y divide-slate-100">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              canEdit={thread.canEditOwn && comment.format === "text" && canChangeComment("edit", { authorId: comment.author.id }, viewer)}
              canDelete={canChangeComment("delete", { authorId: comment.author.id }, viewer)}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
