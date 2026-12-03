// Hàm thuần cho giao diện "Đề xuất từ trao đổi với Claude" (src/components/discussion/*). Dùng được cả server + client.
// Spec: docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md (mục "Giao diện OS").

import {
  DISCUSSION_LIMITS,
  type DecideResult,
  type DiscussionPriority,
  type DiscussionStoryInput,
  type DiscussionStoryView,
} from "./types";

/** Tham số URL mở sẵn hộp duyệt 1 phiên (`?discussion=<id>`). */
export const DISCUSSION_PARAM = "discussion";

export const PRIORITY_LABEL: Record<DiscussionPriority, string> = {
  HIGH: "Cao",
  MEDIUM: "Vừa",
  LOW: "Thấp",
};

const DATE_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** "23/11/2026" theo giờ Việt Nam; chuỗi ngày hỏng → "". */
export function formatDiscussionDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DATE_FORMAT.format(date);
}

/** Ô tiêu chí (mỗi dòng 1 tiêu chí) → danh sách: bỏ dòng trống, bỏ dấu đầu dòng "- " / "• " / "* ". */
export function acceptanceFromText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-•*]\s+)/, "").trim())
    .filter((line) => line.length > 0);
}

export function acceptanceToText(list: readonly string[]): string {
  return list.join("\n");
}

/** Bản nháp khi sửa 1 US tại chỗ (tiêu chí là chữ nhiều dòng). */
export interface StoryDraft {
  title: string;
  story: string;
  acceptanceText: string;
  priority: DiscussionPriority;
}

export function draftFromStory(story: DiscussionStoryInput): StoryDraft {
  return { title: story.title, story: story.story, acceptanceText: acceptanceToText(story.acceptance), priority: story.priority };
}

export type DraftCheck = { ok: true; value: DiscussionStoryInput } | { ok: false; error: string };

/** Kiểm bản nháp theo DISCUSSION_LIMITS; lỗi = câu tiếng Việt hiện ngay dưới ô sửa. */
export function checkStoryDraft(draft: StoryDraft): DraftCheck {
  const title = draft.title.trim();
  const story = draft.story.trim();
  const acceptance = acceptanceFromText(draft.acceptanceText);
  if (!title) return { ok: false, error: "Cần có tiêu đề" };
  if (title.length > DISCUSSION_LIMITS.title) return { ok: false, error: `Tiêu đề tối đa ${DISCUSSION_LIMITS.title} ký tự` };
  if (!story) return { ok: false, error: "Cần có nội dung US" };
  if (story.length > DISCUSSION_LIMITS.story) return { ok: false, error: `Nội dung US tối đa ${DISCUSSION_LIMITS.story} ký tự` };
  if (acceptance.length < DISCUSSION_LIMITS.acceptanceMin) return { ok: false, error: "Cần ít nhất 1 tiêu chí chấp nhận" };
  if (acceptance.length > DISCUSSION_LIMITS.acceptanceMax) {
    return { ok: false, error: `Tối đa ${DISCUSSION_LIMITS.acceptanceMax} tiêu chí chấp nhận` };
  }
  if (acceptance.some((line) => line.length > DISCUSSION_LIMITS.acceptanceItem)) {
    return { ok: false, error: `Mỗi tiêu chí tối đa ${DISCUSSION_LIMITS.acceptanceItem} ký tự` };
  }
  return { ok: true, value: { title, story, acceptance, priority: draft.priority } };
}

/** Các trường đã đổi so với US gốc (gửi updateDiscussionStory); không đổi gì → null. */
export function storyPatch(original: DiscussionStoryInput, next: DiscussionStoryInput): Partial<DiscussionStoryInput> | null {
  const patch: Partial<DiscussionStoryInput> = {
    ...(next.title !== original.title ? { title: next.title } : {}),
    ...(next.story !== original.story ? { story: next.story } : {}),
    ...(acceptanceToText(next.acceptance) !== acceptanceToText(original.acceptance) ? { acceptance: next.acceptance } : {}),
    ...(next.priority !== original.priority ? { priority: next.priority } : {}),
  };
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Id các US còn chọn được (chờ duyệt), theo thứ tự đọc. */
export function pendingStoryIds(stories: readonly DiscussionStoryView[]): string[] {
  return [...stories].sort((a, b) => a.position - b.position).filter((s) => s.status === "PENDING").map((s) => s.id);
}

/** Lời báo sau khi duyệt: dòng chính (số đã đưa / đã bỏ) + dòng phụ (mục bỏ qua kèm lý do, số còn chờ). */
export function decideToast(result: DecideResult): { message: string; description: string | null } {
  const parts = [
    result.added.length > 0 ? `Đã đưa ${result.added.length} mục vào Discovery` : null,
    result.dropped.length > 0 ? `Đã bỏ ${result.dropped.length} mục` : null,
  ].filter((p): p is string => p !== null);
  const message = parts.length > 0 ? parts.join(" · ") : "Không có mục nào được duyệt";
  const skipped = result.skipped.map((s) => (s.position === null ? s.reason : `Mục ${s.position}: ${s.reason}`));
  const details = [
    ...(skipped.length > 0 ? [`Bỏ qua — ${skipped.join("; ")}`] : []),
    ...(result.pendingLeft > 0 ? [`Còn ${result.pendingLeft} mục chờ duyệt`] : []),
  ];
  return { message, description: details.length > 0 ? details.join(". ") : null };
}
