// Hộp thư nhóm của bot (GET /api/agent/v1/groups/inbox — Agent CSKH): trong 1 chuỗi (tin gốc + trả lời) ở kênh nhóm, tin nào của người
// còn chờ bot trả lời. THUẦN — có test. Phần đọc DB / kiểm thành viên ở group-inbox.ts.

import type { ChatLine } from "@/lib/agent/inbox-model";

/** Chỉ xét chuỗi có tin gốc trong từng này giờ (máy chạy bot tắt lâu thì bỏ chuỗi cũ, không trả lời muộn). */
export const GROUP_WINDOW_HOURS = 24;
/** Số chuỗi tối đa trả mỗi lượt (máy chạy bot xử lý lần lượt). */
export const GROUP_THREADS_LIMIT = 10;
/** Số tin trước đó trong chuỗi gửi kèm làm ngữ cảnh. */
export const GROUP_HISTORY_MESSAGES = 30;

/**
 * 1 chuỗi: `root` (tin gốc) + `replies` (thứ tự bất kỳ) — người gọi đã bỏ tin của bot khác và người bị khoá, chỉ còn tin của bot này
 * + người thật. Mốc = max(tin cuối của bot trong chuỗi, `skippedAt` — lần bot "bỏ qua" chuỗi). Tin chờ = tin của người SAU mốc
 * (có thể gồm cả tin gốc), cũ → mới; lịch sử = tối đa GROUP_HISTORY_MESSAGES tin ngay trước tin chờ đầu tiên.
 * Tin gốc quá GROUP_WINDOW_HOURS giờ hoặc không còn tin chờ → null.
 */
export function pendingThread<T extends ChatLine>(
  root: T,
  replies: readonly T[],
  botUserId: string,
  skippedAt: Date | null,
  now: Date,
): { pending: T[]; history: T[] } | null {
  if (root.createdAt.getTime() < now.getTime() - GROUP_WINDOW_HOURS * 3_600_000) return null;
  // Tin gốc luôn đứng đầu chuỗi, dù giờ trả lời có lệch.
  const ordered = [root, ...[...replies].filter((m) => m.id !== root.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())];
  const lastBot = ordered.findLastIndex((m) => m.authorId === botUserId);
  const skipped = skippedAt?.getTime() ?? -Infinity;
  // Sau tin cuối của bot (theo thứ tự — 2 tin cùng mốc giờ vẫn đúng) và sau lần bỏ qua.
  const firstPending = ordered.findIndex((m, i) => i > lastBot && m.authorId !== botUserId && m.createdAt.getTime() > skipped);
  if (firstPending === -1) return null;
  const pending = ordered.slice(firstPending);
  return { pending, history: ordered.slice(Math.max(0, firstPending - GROUP_HISTORY_MESSAGES), firstPending) };
}

/** Chuỗi chờ lâu nhất trước (theo tin chờ đầu tiên), tối đa GROUP_THREADS_LIMIT chuỗi. */
export function oldestThreadsFirst<T extends { pending: readonly { createdAt: Date }[] }>(threads: readonly T[]): T[] {
  return [...threads]
    .filter((t) => t.pending.length > 0)
    .sort((a, b) => a.pending[0].createdAt.getTime() - b.pending[0].createdAt.getTime())
    .slice(0, GROUP_THREADS_LIMIT);
}
