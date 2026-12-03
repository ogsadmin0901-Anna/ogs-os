// Hộp thư của bot trợ lý (GET /api/agent/v1/inbox): trong 1 cuộc nhắn riêng, tin nào của người còn chờ bot trả lời. THUẦN — có test.

/** Chỉ trả lời tin trong từng này giờ (máy chạy bot tắt lâu thì bỏ tin cũ, không trả lời muộn). Bằng ASKER_WINDOW_HOURS. */
export const INBOX_WINDOW_HOURS = 6;
/** Số tin trước đó gửi kèm làm ngữ cảnh. */
export const HISTORY_MESSAGES = 10;

/** Tin chỉ có tệp (không chữ) → bot đọc thấy câu này. */
export const ATTACHMENT_ONLY_TEXT = "(gửi tệp đính kèm)";

/** Chữ của 1 tin chat cho bot đọc (tin chat là chữ thường — chỉ bỏ khoảng trắng 2 đầu). */
export function chatText(content: string): string {
  return content.trim() || ATTACHMENT_ONLY_TEXT;
}

export interface ChatLine {
  id: string;
  authorId: string;
  content: string;
  createdAt: Date;
}

/**
 * `messages` (thứ tự bất kỳ) của 1 cuộc nhắn riêng với bot → tin của người viết SAU lần trả lời cuối của bot (trong INBOX_WINDOW_HOURS)
 * + tối đa HISTORY_MESSAGES tin ngay trước đó. Không còn tin chờ → null.
 */
export function pendingConversation<T extends ChatLine>(
  messages: readonly T[],
  botUserId: string,
  now: Date,
): { pending: T[]; history: T[] } | null {
  const ordered = [...messages].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const lastBot = ordered.findLastIndex((m) => m.authorId === botUserId);
  const since = now.getTime() - INBOX_WINDOW_HOURS * 3_600_000;
  const pending = ordered.slice(lastBot + 1).filter((m) => m.authorId !== botUserId && m.createdAt.getTime() >= since);
  if (pending.length === 0) return null;
  const firstPending = ordered.indexOf(pending[0]);
  return { pending, history: ordered.slice(Math.max(0, firstPending - HISTORY_MESSAGES), firstPending) };
}
