// Bình luận "tự hiện" (không cần tải lại trang): danh sách bình luận nạp lại định kỳ khi tab đang xem. THUẦN — có test.
// So "chữ ký" để chỉ cập nhật khi thật sự có thay đổi (thêm / xoá / sửa bình luận, câu hỏi bấm chọn vừa được trả lời) → không render thừa.

/** Nạp lại mỗi 8 s khi tab đang hiện (AI / người khác vừa bình luận là thấy trong vài giây). Tab ẩn → không gọi. */
export const COMMENTS_LIVE_REFRESH_MS = 8000;

interface CommentLike {
  id: string;
  content: string;
  agentQuestion?: { answeredAt: Date | string | null } | null;
}

export function commentsSignature(comments: readonly CommentLike[]): string {
  return comments
    .map((c) => `${c.id}:${c.content.length}:${c.agentQuestion?.answeredAt ? new Date(c.agentQuestion.answeredAt).getTime() : ""}`)
    .join("|");
}

export function sameComments(a: readonly CommentLike[], b: readonly CommentLike[]): boolean {
  return a.length === b.length && commentsSignature(a) === commentsSignature(b);
}
