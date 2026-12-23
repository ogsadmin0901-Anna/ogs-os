import "server-only";
import { db } from "@/lib/db";
import { toLastMessage, type LastMessageRow } from "@/lib/mobile/chat-model";
import type { ChatListLastMessage } from "@/lib/chat/chat-list-model";

// Tin cuối của từng kênh — dùng chung danh sách hội thoại của Ogs OS App (lib/mobile/chat.ts) và cột trái 09 Chat trên Web (OGS-225).
// KHÔNG kiểm quyền: nơi gọi chỉ truyền id kênh đã lấy qua getChannels (đã lọc theo quyền người xem).

/** Tin cuối (tin gốc, không tính trả lời trong luồng) của từng kênh — 1 truy vấn, mỗi kênh đi đúng index (channelId, createdAt). */
export async function loadLastMessages(channelIds: string[]): Promise<LastMessageRow[]> {
  if (channelIds.length === 0) return [];
  return db.$queryRaw<LastMessageRow[]>`
    SELECT c.id AS "channelId", m.id, m.content, m."createdAt", m."authorId", u.name AS "authorName",
           (SELECT array_agg(a.kind::text ORDER BY a."createdAt") FROM chat_attachment a WHERE a."messageId" = m.id) AS kinds
      FROM unnest(${channelIds}::text[]) AS c(id)
      CROSS JOIN LATERAL (
        SELECT mm.id, mm.content, mm."createdAt", mm."authorId"
          FROM chat_message mm
         WHERE mm."channelId" = c.id AND mm."parentId" IS NULL
         ORDER BY mm."createdAt" DESC
         LIMIT 1
      ) m
      JOIN "user" u ON u.id = m."authorId"`;
}

/** Tin cuối theo id kênh, dạng gửi được xuống trình duyệt (preview 1 dòng, giờ ISO). */
export async function loadLastMessagePreviews(channelIds: string[]): Promise<Record<string, ChatListLastMessage>> {
  const rows = await loadLastMessages(channelIds);
  return Object.fromEntries(rows.map((row) => [row.channelId, toLastMessage(row)]));
}
