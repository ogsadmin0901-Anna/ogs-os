"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addComment, getCommentThread, deleteComment, type CommentParent } from "@/actions/comments";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format-date";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { RichTextEditor } from "@/components/rich-text-editor";
import { actionErrorMessage } from "@/lib/action-error";
import { commentUploadTarget, hasRichContent, type EditorUploadTarget } from "@/lib/rich-media";
import { AgentQuestionCard, type AgentQuestionData } from "@/components/agent-question-card";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { COMMENTS_LIVE_REFRESH_MS, sameComments } from "@/lib/comments-live";
import { orderReportParts } from "@/lib/comment-order";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

interface Comment {
  id: string;
  content: string;
  createdAt: Date;
  author: { id: string; name: string; role: string; avatarUrl?: string | null };
  /** Bộ câu hỏi có lựa chọn của bot AI (getCommentThread) — null với bình luận thường. */
  agentQuestion?: AgentQuestionData | null;
}

/** Chữ hiển thị — màn nào cần tiếng Việt thì truyền vào; mặc định giữ chữ cũ. */
export interface CommentsSectionTexts {
  heading: string;
  placeholder: string;
  submit: string;
  submitting: string;
  cancel: string;
  empty: string;
  remove: string;
  loadFailed: string;
  actionFailed: string;
}

const DEFAULT_TEXTS = (tr: Translate): CommentsSectionTexts => ({
  heading: tr("comments"),
  placeholder: tr("addAComment"),
  submit: tr("luu"),
  submitting: tr("dangGui"),
  cancel: tr("huy"),
  empty: tr("noCommentsYet"),
  remove: tr("xoa"),
  loadFailed: tr("khongTaiDuocBinhLuan"),
  actionFailed: tr("thatBai"),
});

interface Props {
  bugId?: string;
  testCaseId?: string;
  workItemId?: string;
  subtaskId?: string;
  dealId?: string;
  goalId?: string;
  customerId?: string;
  currentUserId?: string;
  /** Nơi nhận ảnh / tệp chèn vào bình luận; mặc định theo đối tượng cha (subtask phải truyền work item cha). */
  uploadTarget?: EditorUploadTarget;
  texts?: Partial<CommentsSectionTexts>;
}

export function CommentsSection({ bugId, testCaseId, workItemId, subtaskId, dealId, goalId, customerId, currentUserId, uploadTarget, texts }: Props) {
  const locale = useAppLocale();
  const tr = useTranslations("components.commentsSection");
  const router = useRouter();
  const t = { ...DEFAULT_TEXTS(tr), ...texts };
  const loadFailed = t.loadFailed;
  const [comments, setComments] = useState<Comment[]>([]);
  // Quyền của người xem (server tính theo vai trò space): ẩn ô nhập / nút xoá bình luận người khác. Server vẫn kiểm lại.
  const [access, setAccess] = useState({ canComment: false, canModerate: false, viewerId: currentUserId ?? "" });
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const parent = useMemo<CommentParent>(
    () => ({ bugId, testCaseId, workItemId, subtaskId, dealId, goalId, customerId }),
    [bugId, testCaseId, workItemId, subtaskId, dealId, goalId, customerId],
  );

  useEffect(() => {
    // Panel đổi item nhanh → bỏ kết quả fetch cũ, tránh hiện comment của item trước.
    let stale = false;
    setLoading(true);
    getCommentThread(parent)
      .then((thread) => {
        if (stale) return;
        setComments(thread.comments as Comment[]);
        setAccess({ canComment: thread.canComment, canModerate: thread.canModerate, viewerId: thread.viewerId });
      })
      .catch(() => { if (!stale) toast.error(loadFailed); })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [parent, loadFailed]);

  // Bình luận tự hiện (AI / người khác vừa trả lời là thấy, không cần tải lại trang): nạp lại mỗi ~8 s khi tab đang xem, khi quay lại
  // tab, và khi có thông báo realtime. Chỉ cập nhật khi danh sách thật sự đổi (lib/comments-live).
  const liveRefresh = useRef<() => void>(() => {});
  useEffect(() => {
    let cancelled = false;
    let busy = false;
    const refresh = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const thread = await getCommentThread(parent);
        if (!cancelled) setComments((prev) => (sameComments(prev, thread.comments as Comment[]) ? prev : (thread.comments as Comment[])));
      } catch {
        // mạng chập chờn → lượt sau thử lại, không báo lỗi
      } finally {
        busy = false;
      }
    };
    liveRefresh.current = () => void refresh();
    const timer = window.setInterval(() => void refresh(), COMMENTS_LIVE_REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [parent]);
  useRealtimeEvents((event) => {
    if (event.type === "notification_new") liveRefresh.current();
  });

  const [editing, setEditing] = useState(false);
  const isEmpty = !hasRichContent(content);
  const upload = uploadTarget ?? commentUploadTarget({ workItemId, bugId, testCaseId, goalId });

  async function reload() {
    try {
      const updated = await getCommentThread(parent);
      setComments(updated.comments as Comment[]);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t.actionFailed)); }
  }

  async function handleSubmit() {
    if (isEmpty) return;
    setSubmitting(true);
    try {
      await addComment({ content, ...parent });
      setContent("");
      setEditing(false);
      // Refresh comments
      const updated = await getCommentThread(parent);
      setComments(updated.comments as Comment[]);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t.actionFailed)); }
    finally { setSubmitting(false); }
  }

  async function handleDelete(commentId: string) {
    try {
      await deleteComment(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t.actionFailed)); }
  }

  return (
    <div>
      <Label className="text-[11px] text-slate-500 mb-2">{t.heading} ({comments.length})</Label>

      {/* Add comment — chỉ khi có quyền "Viết bình luận" */}
      {access.canComment && <div className="mb-3">
        {editing ? (
          <>
            <RichTextEditor value={content} onChange={setContent} placeholder={t.placeholder} autoFocus upload={upload} />
            <div className="flex items-center gap-2 mt-2">
              <button onClick={handleSubmit} disabled={submitting || isEmpty}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40 transition-colors">
                {submitting ? t.submitting : t.submit}
              </button>
              <button onClick={() => { setContent(""); setEditing(false); }} className="text-[12px] text-slate-500 hover:text-slate-700">{t.cancel}</button>
            </div>
          </>
        ) : (
          <button onClick={() => setEditing(true)}
            className="block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-[15px] text-slate-500 hover:border-slate-300 hover:bg-slate-50 transition-colors">
            {t.placeholder}
          </button>
        )}
      </div>}

      {/* Comments list */}
      {loading ? (
        <div className="space-y-2">
          <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
        </div>
      ) : comments.length === 0 ? (
        <p className="text-[12px] text-slate-500 py-2">{t.empty}</p>
      ) : (
        <div className="space-y-2">
          {orderReportParts(comments).map((comment) => (
            <div key={comment.id} className="group rounded-lg border border-slate-100 px-3 py-2.5">
              <div className="flex items-center gap-2 mb-1">
                <UserCardTrigger userId={comment.author.id} name={comment.author.name} className="min-w-0 gap-2">
                  <UserAvatar name={comment.author.name} avatarUrl={comment.author.avatarUrl} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[10px] font-bold text-white" />
                  <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800 hover:underline">{comment.author.name}</span>
                </UserCardTrigger>
                <span className="shrink-0 text-[13px] text-slate-500">{formatDate(comment.createdAt, locale)}</span>
                {(comment.author.id === (currentUserId ?? access.viewerId) || access.canModerate) && (
                  <button onClick={() => handleDelete(comment.id)}
                    className="ml-auto shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-[12px] text-slate-500 hover:text-red-600 transition-all">
                    {t.remove}
                  </button>
                )}
              </div>
              <div className="ml-8 min-w-0 break-words text-[15px] text-slate-700">
                {comment.agentQuestion ? (
                  <AgentQuestionCard
                    question={comment.agentQuestion}
                    canAnswer={access.canComment}
                    onAnswered={reload}
                    fallback={<RichTextEditor value={comment.content} readOnly />}
                  />
                ) : (
                  <RichTextEditor value={comment.content} readOnly />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
