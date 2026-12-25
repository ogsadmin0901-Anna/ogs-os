import "server-only";
import { db } from "@/lib/db";
import type { ChatPushMessage } from "@/lib/push/chat-push-model";
import { getUserGrants } from "@/lib/rbac/can";
import { PROJECT_AREA_SPACE_TYPES, canViewProjectArea, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";

// Phần đọc db dùng chung của đẩy tin chat: FCM cho Ogs OS App (chat-push.ts) và Web Push (chat-web-push.ts, OGS-266).

const THREAD_USERS_MAX = 100;

export async function loadChatPushMessage(messageId: string): Promise<ChatPushMessage | null> {
  const msg = await db.chatMessage.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      content: true,
      channelId: true,
      parentId: true,
      author: { select: { id: true, name: true, avatarUrl: true } },
      channel: { select: { name: true, type: true } },
      attachments: { select: { kind: true } },
      parent: { select: { authorId: true, replies: { select: { authorId: true }, distinct: ["authorId"], take: THREAD_USERS_MAX } } },
    },
  });
  if (!msg) return null;
  return {
    id: msg.id,
    channelId: msg.channelId,
    channelName: msg.channel.name,
    channelType: msg.channel.type,
    parentId: msg.parentId,
    content: msg.content,
    author: msg.author,
    attachments: msg.attachments,
    ...(msg.parent && { threadUserIds: [...new Set([msg.parent.authorId, ...msg.parent.replies.map((r) => r.authorId)])] }),
  };
}

/**
 * OGS-146: kênh gắn dự án thuộc khu "Dự án & Công việc" → chỉ người có quyền xem khu đó (bot luôn có) được nhận đẩy. Kênh khác → null
 * (không lọc thêm).
 */
export async function projectAreaReaders(channelId: string, userIds: readonly string[]): Promise<Set<string> | null> {
  const channel = await db.chatChannel.findUnique({
    where: { id: channelId },
    select: { project: { select: { space: { select: { type: true } } } } },
  });
  if (!isSpaceTypeBlocked(PROJECT_AREA_SPACE_TYPES, channel?.project?.space.type)) return null;
  const ids = [...new Set(userIds)];
  const grants = await Promise.all(ids.map((id) => getUserGrants(id)));
  return new Set(ids.filter((_, i) => canViewProjectArea(grants[i])));
}
