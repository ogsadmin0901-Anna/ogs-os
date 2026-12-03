import "server-only";
import { db } from "@/lib/db";
import { TYPING_TTL_MS } from "@/lib/chat-typing-model";
import type { ChatEvent } from "@/lib/chat-pubsub";

/**
 * Phát chỉ báo "đang soạn…" của `user` trong kênh `channelId` tới mọi người đang mở chat (pg NOTIFY chat_event → SSE → khung chat).
 * Không lưu DB. Người gọi tự kiểm `user` là thành viên kênh. label null = tắt.
 */
export async function publishTyping(channelId: string, user: { id: string; name: string }, label: string | null): Promise<void> {
  const event: ChatEvent = { type: "typing", channelId, userId: user.id, name: user.name, label, ttlMs: TYPING_TTL_MS };
  await db.$executeRaw`SELECT pg_notify('chat_event', ${JSON.stringify(event)})`;
}
