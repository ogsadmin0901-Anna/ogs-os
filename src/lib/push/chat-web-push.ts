import "server-only";
import { db } from "@/lib/db";
import { loadChatPushMessage, projectAreaReaders } from "@/lib/push/chat-push-data";
import { deliverWebPush, isWebPushConfigured } from "@/lib/push/web-push";
import { isSensitiveSpace, planChatWebPush, type ChatWebPushCandidate } from "@/lib/push/web-push-model";

// Web Push cho 1 tin Chat vừa gửi (OGS-266) — gọi từ queueChatPush (chat-push.ts) sau khi trả lời người gửi.
// Ai nhận: người có máy đã bật Web Push, là thành viên kênh (kênh công khai: ai cũng được, nhưng chỉ khi bị nhắc tên), còn xem được khu
// Dự án nếu kênh gắn dự án, chưa tắt "Chat" ở trang Thông báo; chỉ tin riêng / được nhắc tên (web-push-model.ts). Agent, tài khoản khoá,
// giờ yên lặng, đăng ký hết hạn: web-push.ts.

export async function pushChatWebMessage(messageId: string): Promise<void> {
  if (!isWebPushConfigured()) return;
  const msg = await loadChatPushMessage(messageId);
  if (!msg) return;

  const memberIds = new Set(
    (await db.channelMember.findMany({ where: { channelId: msg.channelId }, select: { userId: true } })).map((m) => m.userId),
  );
  // Người có ít nhất 1 máy đã bật (không phải người gửi).
  let users = await db.user.findMany({
    where: {
      id: msg.channelType === "PUBLIC" ? { not: msg.author.id } : { in: [...memberIds].filter((id) => id !== msg.author.id) },
      locked: false,
      role: { not: "SYSTEM" },
      webPushSubscriptions: { some: {} },
    },
    select: { id: true, name: true, notificationSetting: { select: { chat: true } } },
  });
  const allowed = await projectAreaReaders(msg.channelId, users.map((u) => u.id));
  if (allowed) users = users.filter((u) => allowed.has(u.id));
  if (users.length === 0) return;

  const channel = await db.chatChannel.findUnique({
    where: { id: msg.channelId },
    select: { project: { select: { space: { select: { type: true, key: true } } } } },
  });
  const candidates: ChatWebPushCandidate[] = users.map((u) => ({
    userId: u.id,
    name: u.name,
    isMember: memberIds.has(u.id),
    chatEnabled: u.notificationSetting?.chat ?? true,
  }));
  const plan = planChatWebPush(msg, candidates, isSensitiveSpace(channel?.project?.space));
  await deliverWebPush(plan);
}
