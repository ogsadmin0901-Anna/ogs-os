"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { Button } from "@/components/ui/button";
import { RichTextEditor } from "@/components/rich-text-editor";
import { addComment, updateComment, deleteComment } from "@/actions/comments";
import { ROLE_COLOR } from "@/lib/constants";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { commentUploadTarget, hasRichContent } from "@/lib/rich-media";

interface Comment {
  id: string;
  content: string;
  createdAt: Date;
  author: { id: string; name: string; role: string; avatarUrl?: string | null };
}

interface CommentsProps {
  comments: Comment[];
  bugId?: string;
  testCaseId?: string;
  workItemId?: string;
  currentUserId: string;
  currentUserRole: string;
  /** Có quyền "Viết bình luận" (getCommentThread) — false thì ẩn ô nhập. Mặc định true. */
  canComment?: boolean;
  /** Xoá được bình luận của người khác ("comment.delete" / ADMIN). Mặc định: ADMIN. */
  canModerate?: boolean;
}


export function Comments({ comments, bugId, testCaseId, workItemId, currentUserId, currentUserRole, canComment = true, canModerate }: CommentsProps) {
  const router = useRouter();
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const upload = commentUploadTarget({ workItemId, bugId, testCaseId });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hasRichContent(content)) return;

    setSubmitting(true);
    try {
      await addComment({ content: content.trim(), bugId, testCaseId, workItemId });
      setContent("");
      toast.success("Comment added");
      router.refresh();
    } catch {
      toast.error("Failed to add comment");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdate(id: string) {
    if (!hasRichContent(editContent)) return;
    try {
      await updateComment(id, editContent.trim());
      setEditingId(null);
      toast.success("Comment updated");
      router.refresh();
    } catch {
      toast.error("Failed to update");
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this comment?")) return;
    try {
      await deleteComment(id);
      toast.success("Comment deleted");
      router.refresh();
    } catch {
      toast.error("Failed to delete");
    }
  }

  return (
    <div className="space-y-4">
      {/* Add comment form — chỉ khi có quyền "Viết bình luận" */}
      {canComment && <form onSubmit={handleSubmit} className="space-y-3">
        <RichTextEditor value={content} onChange={setContent} placeholder="Write a comment..." upload={upload} />
        <Button
          type="submit"
          disabled={submitting || !hasRichContent(content)}
          className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
        >
          {submitting ? "Posting..." : "Post"}
        </Button>
      </form>}

      {/* Comments list */}
      {comments.length > 0 ? (
        <div className="space-y-3">
          {comments.map((comment) => {
            const isAuthor = comment.author.id === currentUserId;
            const canDeleteOthers = canModerate ?? currentUserRole === "ADMIN";
            const isEditing = editingId === comment.id;

            return (
              <div key={comment.id} className="rounded-lg border border-slate-200/60 bg-white p-3">
                {/* Header */}
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserCardTrigger userId={comment.author.id} name={comment.author.name} className="gap-2">
                      <UserAvatar name={comment.author.name} avatarUrl={comment.author.avatarUrl} className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[9px] font-bold text-slate-600" />
                      <span className="text-[12px] font-semibold text-slate-800 hover:underline">{comment.author.name}</span>
                    </UserCardTrigger>
                    <span className={`inline-flex rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${ROLE_COLOR[comment.author.role] ?? "bg-slate-100 text-slate-600"}`}>
                      {comment.author.role}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {formatDate(comment.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {isAuthor && !isEditing && (
                      <button
                        onClick={() => { setEditingId(comment.id); setEditContent(comment.content); }}
                        className="text-[11px] text-slate-400 transition-colors hover:text-blue-500"
                      >
                        Edit
                      </button>
                    )}
                    {(canDeleteOthers || isAuthor) && (
                      <button
                        onClick={() => handleDelete(comment.id)}
                        className="text-[11px] text-slate-400 transition-colors hover:text-red-500"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Content or edit form */}
                {isEditing ? (
                  <div className="space-y-2">
                    <RichTextEditor value={editContent} onChange={setEditContent} upload={upload} />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => handleUpdate(comment.id)}
                        disabled={!hasRichContent(editContent)}
                        className="h-7 bg-blue-600 px-3 text-[11px] font-medium hover:bg-blue-700"
                      >
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditingId(null)}
                        className="h-7 border-slate-200 px-3 text-[11px] font-medium text-slate-500"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[13px] text-slate-700"><RichTextEditor value={comment.content} readOnly /></div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="py-4 text-center text-[12px] text-slate-400">No comments yet</p>
      )}
    </div>
  );
}
