import { z } from "zod";

// Popup sự kiện / việc trên Calendar — phần "Mô tả" + "Bình luận" (owner 2026-10-28). File THƯỜNG, thuần (không db) →
// client + server + unit test (calendar-discussion.test.ts) dùng chung.
//  - Sự kiện gắn Story / Task (work item) hoặc subtask → mô tả + bình luận của CHÍNH việc đó (subtask có bình luận riêng).
//  - Sự kiện không gắn việc → mô tả = ghi chú của sự kiện, bình luận = TimeBlockComment (văn bản thuần).
// Server action: src/actions/time-block-comments.ts.

export const CALENDAR_COMMENT_MAX = 5000;
/** Mô tả dài hơn ngần này ký tự (đã bỏ thẻ HTML) hoặc nhiều dòng hơn → thu gọn, có nút "Xem thêm". */
export const DESCRIPTION_COLLAPSE_CHARS = 280;
export const DESCRIPTION_COLLAPSE_LINES = 6;

/** Nơi bình luận: sự kiện (TimeBlockComment) hoặc việc gắn với sự kiện (Comment của work item / subtask). */
export type DiscussionTargetKind = "block" | "item" | "subtask";

export interface DiscussionTarget {
  kind: DiscussionTargetKind;
  id: string;
}

export interface DiscussionComment {
  id: string;
  /** "html" = bình luận của work item / subtask (rich text) · "text" = bình luận sự kiện (văn bản thuần). */
  format: "html" | "text";
  body: string;
  /** ISO instant. */
  createdAt: string;
  /** ISO instant — sau createdAt = đã sửa (chỉ bình luận sự kiện; lúc tạo 2 cột bằng nhau). */
  updatedAt: string | null;
  author: { id: string; name: string; avatarUrl: string | null };
}

export interface DiscussionThread {
  target: DiscussionTarget;
  /** Mới nhất trước (như phần bình luận của work item). */
  comments: DiscussionComment[];
  canComment: boolean;
  /** Xoá được bình luận của người khác. */
  canModerate: boolean;
  /** Chỉ bình luận sự kiện (văn bản thuần) mới sửa được trong popup. */
  canEditOwn: boolean;
  viewerId: string;
}

export interface DiscussionWork {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  /** HTML rich text của work item / subtask (hiển thị chỉ đọc qua editor — schema tiptap lọc thẻ lạ). */
  description: string | null;
}

export type DiscussionPerson = DiscussionComment["author"];

/** Dữ liệu phần Mô tả + Bình luận của popup. `viewer` = người xem (tác giả của bình luận đang gửi lạc quan). */
export type CalendarDiscussion = { viewer: DiscussionPerson } & (
  | {
      kind: "work";
      work: DiscussionWork;
      /** Đang xem subtask → việc cha (mô tả của việc cha, thu gọn). */
      parent: DiscussionWork | null;
      thread: DiscussionThread;
    }
  | {
      kind: "event";
      /** Ghi chú của sự kiện (văn bản thuần) = mô tả. */
      notes: string | null;
      /** null = người xem thấy sự kiện trên lịch nhưng không thuộc sự kiện → không xem bình luận. */
      thread: DiscussionThread | null;
    }
  /** Sự kiện gắn việc người xem không được thấy (trên lịch hiện "Bận") → không hiện mô tả / bình luận. */
  | { kind: "hidden" }
);

/** Nội dung bình luận gửi lên: văn bản thuần, bỏ khoảng trắng 2 đầu, không rỗng, ≤ CALENDAR_COMMENT_MAX. */
export const calendarCommentBodySchema = z
  .string("Nội dung bình luận không hợp lệ")
  .trim()
  .min(1, "Bình luận không được để trống")
  .max(CALENDAR_COMMENT_MAX, `Bình luận tối đa ${CALENDAR_COMMENT_MAX} ký tự`);

const idSchema = z.string("Mã không hợp lệ").min(1, "Mã không hợp lệ").max(40, "Mã không hợp lệ");

export const discussionTargetSchema = z.object(
  { kind: z.enum(["block", "item", "subtask"], "Đối tượng bình luận không hợp lệ"), id: idSchema },
  "Thiếu đối tượng bình luận",
);

/** Mở phần thảo luận theo khối (sự kiện) hoặc theo việc (popup chi tiết việc / chip hạn chót). */
export const discussionSourceSchema = z.union(
  [
    z.object({ blockId: idSchema }),
    z.object({ task: z.object({ kind: z.enum(["item", "subtask"], "Loại công việc không hợp lệ"), id: idSchema }) }),
  ],
  "Thiếu sự kiện hoặc công việc cần xem",
);

export type DiscussionSource = z.infer<typeof discussionSourceSchema>;

export const addCalendarCommentSchema = z.object({ target: discussionTargetSchema, body: calendarCommentBodySchema }, "Thiếu nội dung bình luận");
export const updateCalendarCommentSchema = z.object({ id: idSchema, body: calendarCommentBodySchema }, "Thiếu nội dung bình luận");
export const deleteCalendarCommentSchema = z.object({ target: discussionTargetSchema, id: idSchema }, "Thiếu bình luận cần xoá");

// ==================== Quyền bình luận sự kiện ====================

export interface BlockCommentFacts {
  actorId: string;
  isAdmin: boolean;
  ownerId: string;
  createdById: string;
  attendeeIds: readonly string[];
  /** Người xem xếp lịch hộ được chủ lịch ("calendar.manage"). */
  managesOwner: boolean;
  /** Sự kiện thuộc 1 space và người xem là thành viên space đó. */
  inBlockSpace: boolean;
}

export interface BlockCommentAccess {
  canRead: boolean;
  canWrite: boolean;
  /** Xoá bình luận của người khác: chủ lịch, Admin. */
  canModerate: boolean;
}

/**
 * Bình luận sự kiện: chủ lịch, người tạo, người tham gia, người xếp lịch hộ chủ lịch, thành viên space của sự kiện (nếu
 * có), Admin — đọc + viết. Đồng nghiệp chỉ "nhìn thấy" lịch (cùng space) KHÔNG đọc được → sự kiện riêng không lộ.
 */
export function blockCommentAccess(facts: BlockCommentFacts): BlockCommentAccess {
  const { actorId } = facts;
  const participant = actorId === facts.ownerId || actorId === facts.createdById || facts.attendeeIds.includes(actorId);
  const canRead = participant || facts.isAdmin || facts.managesOwner || facts.inBlockSpace;
  return { canRead, canWrite: canRead, canModerate: facts.isAdmin || actorId === facts.ownerId };
}

/** Sửa: chỉ tác giả. Xoá: tác giả hoặc người có quyền xoá bình luận người khác. */
export function canChangeComment(
  action: "edit" | "delete",
  comment: { authorId: string },
  viewer: { id: string; canModerate: boolean },
): boolean {
  if (comment.authorId === viewer.id) return true;
  return action === "delete" && viewer.canModerate;
}

/** Ai nhận thông báo khi có bình luận mới trên sự kiện: chủ lịch, người tạo, người tham gia — trừ tác giả. */
export function blockCommentRecipients(
  block: { ownerId: string; createdById: string; attendeeIds: readonly string[] },
  authorId: string,
): string[] {
  return [...new Set([block.ownerId, block.createdById, ...block.attendeeIds])].filter((id) => id !== authorId);
}

// ==================== Văn bản ====================

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

/**
 * Văn bản thuần (ô nhập của popup) → HTML cho bình luận work item / subtask (cùng định dạng rich text của panel):
 * đoạn cách nhau dòng trống → <p>, xuống dòng → <br>. Mọi ký tự đặc biệt được escape.
 */
export function plainTextToCommentHtml(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("");
}

/** HTML → văn bản thô để đo độ dài (không dùng để hiển thị). */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Mô tả có nội dung thật (không chỉ thẻ rỗng / khoảng trắng; ảnh / video / bảng cũng tính). */
export function hasDescription(value: string | null | undefined, format: "html" | "text"): value is string {
  if (!value) return false;
  if (format === "text") return value.trim().length > 0;
  return htmlToPlainText(value).length > 0 || /<(img|video|table|hr)\b/i.test(value);
}

/** Mô tả dài → thu gọn mặc định. Có ảnh / bảng (HTML) cũng thu gọn (chiếm nhiều chỗ). */
export function isLongDescription(value: string, format: "html" | "text"): boolean {
  const text = format === "html" ? htmlToPlainText(value) : value.trim();
  if (text.length > DESCRIPTION_COLLAPSE_CHARS) return true;
  if (text.split("\n").length > DESCRIPTION_COLLAPSE_LINES) return true;
  return format === "html" && /<(img|video|table)\b/i.test(value);
}

// ==================== Danh sách lạc quan ====================

/** Id tạm của bình luận đang gửi (chưa có id thật). */
export const PENDING_PREFIX = "pending-";
export const isPendingComment = (comment: Pick<DiscussionComment, "id">) => comment.id.startsWith(PENDING_PREFIX);

/** Thêm bình luận lên đầu (mới nhất trước). */
export function withAddedComment(list: readonly DiscussionComment[], comment: DiscussionComment): DiscussionComment[] {
  return [comment, ...list.filter((item) => item.id !== comment.id)];
}

/** Thay bình luận tạm bằng bản server trả về (không thấy bản tạm → thêm lên đầu). */
export function withReplacedComment(list: readonly DiscussionComment[], tempId: string, saved: DiscussionComment): DiscussionComment[] {
  if (!list.some((item) => item.id === tempId)) return withAddedComment(list, saved);
  // Bỏ bản trùng id thật (nếu có) nhưng giữ chính dòng tempId — sửa bình luận thì tempId === saved.id.
  return list.filter((item) => item.id === tempId || item.id !== saved.id).map((item) => (item.id === tempId ? saved : item));
}

export function withoutComment(list: readonly DiscussionComment[], id: string): DiscussionComment[] {
  return list.filter((item) => item.id !== id);
}

/** Trả lại bình luận đã gỡ (xoá lỗi) đúng vị trí — mới nhất trước. */
export function withRestoredComment(list: readonly DiscussionComment[], comment: DiscussionComment): DiscussionComment[] {
  const rest = list.filter((item) => item.id !== comment.id);
  const index = rest.findIndex((item) => Date.parse(item.createdAt) < Date.parse(comment.createdAt));
  return index === -1 ? [...rest, comment] : [...rest.slice(0, index), comment, ...rest.slice(index)];
}

export function withEditedComment(list: readonly DiscussionComment[], id: string, body: string, updatedAt: string): DiscussionComment[] {
  return list.map((item) => (item.id === id ? { ...item, body, updatedAt } : item));
}

/** "14:05 · 28/10/2026" — giờ VN (Calendar luôn theo giờ VN). Đã sửa → thêm " · đã sửa". */
export function formatCommentTime(comment: Pick<DiscussionComment, "createdAt" | "updatedAt">): string {
  const base = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  })
    .formatToParts(new Date(comment.createdAt))
    .reduce<Record<string, string>>((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const text = `${base.hour}:${base.minute} · ${base.day}/${base.month}/${base.year}`;
  const edited = comment.updatedAt !== null && Date.parse(comment.updatedAt) > Date.parse(comment.createdAt);
  return edited ? `${text} · đã sửa` : text;
}
