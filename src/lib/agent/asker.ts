import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { securityLevelWhere } from "@/lib/permissions";
import { GROUP_WINDOW_HOURS, pendingThread } from "@/lib/agent/group-inbox-model";

// "Người hỏi" của bot trợ lý: ai nhắn riêng cho bot trong chat OS thì bot trả lời bằng số liệu MÀ NGƯỜI ĐÓ được xem (route chỉ đọc
// nhận `?for=<username>` — src/lib/agent/api.ts). Chỉ chấp nhận người THẬT đang có tin CHƯA được bot trả lời (tin mới nhất của cuộc nhắn
// riêng là của họ, trong ASKER_WINDOW_HOURS giờ) — bot trả lời xong là hết đọc thay được; token bot (kể cả bị lộ) không đọc thay được một
// người bất kỳ, hay người đã hỏi xong. Bot tự nhắn trước (bản tin) cũng không làm ai thành người hỏi.

/** Tin chờ trả lời phải trong từng này giờ (bằng INBOX_WINDOW_HOURS của hộp thư). */
export const ASKER_WINDOW_HOURS = 6;

export interface Asker {
  id: string;
  username: string;
  name: string;
}

/** Số tin gốc gần nhất của kênh nhóm xét khi tìm người hỏi (bằng hộp thư nhóm — group-inbox.ts). */
const GROUP_ROOTS_SCAN = 300;
const GROUP_REPLIES_PER_THREAD = 100;

/**
 * Người `userId` có tin CHỜ bot trả lời trong 1 chuỗi của kênh nhóm `channelId` (cùng luật hộp thư nhóm: pendingThread + mốc bỏ qua).
 * Kênh phải là kênh nhóm cả bot lẫn người đó là thành viên.
 */
async function waitingInGroup(botUserId: string, userId: string, channelId: string): Promise<boolean> {
  const channel = await db.chatChannel.findFirst({
    where: { id: channelId, type: { not: "DM" }, AND: [{ members: { some: { userId: botUserId } } }, { members: { some: { userId } } }] },
    select: { id: true },
  });
  if (!channel) return false;
  const now = new Date();
  const human = { locked: false, agentTokens: { none: {} } } as const;
  const line = { id: true, authorId: true, content: true, createdAt: true } as const;
  const roots = await db.chatMessage.findMany({
    where: { channelId: channel.id, parentId: null, createdAt: { gte: new Date(now.getTime() - GROUP_WINDOW_HOURS * 3_600_000) }, author: human },
    orderBy: { createdAt: "desc" },
    take: GROUP_ROOTS_SCAN,
    select: {
      ...line,
      replies: { where: { OR: [{ authorId: botUserId }, { author: human }] }, orderBy: { createdAt: "desc" }, take: GROUP_REPLIES_PER_THREAD, select: line },
    },
  });
  // Chỉ chuỗi người đó có viết mới cần xét.
  const mine = roots.filter((r) => r.authorId === userId || r.replies.some((m) => m.authorId === userId));
  if (mine.length === 0) return false;
  const skips = await db.agentChatSkip.findMany({ where: { botId: botUserId, rootId: { in: mine.map((r) => r.id) } }, select: { rootId: true, skippedAt: true } });
  const skippedAt = new Map(skips.map((s) => [s.rootId, s.skippedAt]));
  return mine.some((r) => pendingThread(r, r.replies, botUserId, skippedAt.get(r.id) ?? null, now)?.pending.some((m) => m.authorId === userId));
}

/**
 * Người `username` (người thật, còn hoạt động) đang có tin chưa được bot trả lời — có thì trả người đó.
 * Không có `channelId`: tin nhắn riêng (DM) gửi bot. Có `channelId`: tin chờ trong 1 chuỗi của KÊNH NHÓM đó (bot được thêm vào nhóm,
 * vd "Số liệu kế toán" — hộp thư nhóm src/lib/agent/group-inbox.ts).
 */
export async function resolveAsker(botUserId: string, username: string, channelId?: string): Promise<Asker | null> {
  const user = await db.user.findFirst({
    where: { username, locked: false, agentTokens: { none: {} } },
    select: { id: true, username: true, name: true },
  });
  if (!user || user.id === botUserId) return null;
  if (channelId) return (await waitingInGroup(botUserId, user.id, channelId)) ? user : null;
  const channels = await db.chatChannel.findMany({
    where: { type: "DM", AND: [{ members: { some: { userId: botUserId } } }, { members: { some: { userId: user.id } } }] },
    select: { messages: { where: { parentId: null }, orderBy: { createdAt: "desc" }, take: 1, select: { authorId: true, createdAt: true } } },
  });
  const since = Date.now() - ASKER_WINDOW_HOURS * 3_600_000;
  const waiting = channels.some((c) => {
    const last = c.messages[0];
    return !!last && last.authorId === user.id && last.createdAt.getTime() >= since;
  });
  return waiting ? user : null;
}

/**
 * Trả lời thay người hỏi: việc còn phải là việc BOT cũng xem được (space bot là thành viên + mức bảo mật của bot) — số liệu = phần
 * chung của người hỏi và bot. Bot không phải admin nên đây đúng bằng readableWorkItemWhere của bot.
 */
export function botScopeWhere(scopeUserId: string): Prisma.WorkItemWhereInput {
  return { AND: [securityLevelWhere(scopeUserId), { space: { members: { some: { userId: scopeUserId } } } }] };
}
