import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";
import { isPushConfigured, sendPush } from "@/lib/push/fcm";
import { planChatPush, type ChatPushCandidate, type ChatPushMessage } from "@/lib/push/chat-push-model";
import { getUserGrants } from "@/lib/rbac/can";
import { PROJECT_AREA_SPACE_TYPES, canViewProjectArea, isSpaceTypeBlocked } from "@/lib/rbac/project-gate-model";

// Gửi thông báo đẩy cho 1 tin chat vừa tạo (EXC-1436) — gọi từ sendMessage (src/actions/chat.ts) SAU khi trả lời người gửi (after()),
// nên chậm / lỗi FCM không làm chậm hay hỏng việc gửi tin. Ai nhận: lib/push/chat-push-model.ts. Mã FCM hỏng → xoá thiết bị.

const THREAD_USERS_MAX = 100;
const SEND_CONCURRENCY = 20;

/** Xếp lịch đẩy cho tin `messageId` (không chờ). Ngoài request (script / job) → chạy nền luôn. */
export function queueChatPush(messageId: string): void {
  const run = () => pushChatMessage(messageId).catch((err) => console.error("[push] chat push failed:", err));
  try {
    after(run);
  } catch {
    void run();
  }
}

async function loadMessage(messageId: string): Promise<ChatPushMessage | null> {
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
async function projectAreaReaders(channelId: string, userIds: readonly string[]): Promise<Set<string> | null> {
  const channel = await db.chatChannel.findUnique({
    where: { id: channelId },
    select: { project: { select: { space: { select: { type: true } } } } },
  });
  if (!isSpaceTypeBlocked(PROJECT_AREA_SPACE_TYPES, channel?.project?.space.type)) return null;
  const ids = [...new Set(userIds)];
  const grants = await Promise.all(ids.map((id) => getUserGrants(id)));
  return new Set(ids.filter((_, i) => canViewProjectArea(grants[i])));
}

export async function pushChatMessage(messageId: string): Promise<void> {
  if (!isPushConfigured()) return;
  const msg = await loadMessage(messageId);
  if (!msg) return;

  // Người có máy đăng ký, đang mở tài khoản: thành viên của kênh; kênh công khai thì mọi người (chỉ nhận khi bị @nhắc tên).
  const memberIds = new Set(
    (await db.channelMember.findMany({ where: { channelId: msg.channelId }, select: { userId: true } })).map((m) => m.userId),
  );
  let devices = await db.mobileDevice.findMany({
    where: {
      userId: { not: msg.author.id },
      user: { locked: false },
      ...(msg.channelType === "PUBLIC" ? {} : { userId: { in: [...memberIds].filter((id) => id !== msg.author.id) } }),
    },
    select: { fcmToken: true, user: { select: { id: true, name: true } } },
  });
  const allowed = await projectAreaReaders(msg.channelId, devices.map((d) => d.user.id));
  if (allowed) devices = devices.filter((d) => allowed.has(d.user.id));
  if (devices.length === 0) return;

  const candidates: ChatPushCandidate[] = devices.map((d) => ({ userId: d.user.id, name: d.user.name, isMember: memberIds.has(d.user.id) }));
  const plan = new Map(planChatPush(msg, candidates).map((p) => [p.userId, p.push]));
  const jobs = devices.flatMap((d) => {
    const push = plan.get(d.user.id);
    return push ? [{ fcmToken: d.fcmToken, push }] : [];
  });

  const invalid: string[] = [];
  for (let i = 0; i < jobs.length; i += SEND_CONCURRENCY) {
    const batch = jobs.slice(i, i + SEND_CONCURRENCY);
    const results = await Promise.all(batch.map((job) => sendPush(job.fcmToken, job.push)));
    results.forEach((result, j) => {
      if (!result.ok && result.reason === "invalid_token") invalid.push(batch[j].fcmToken);
    });
  }
  if (invalid.length > 0) await db.mobileDevice.deleteMany({ where: { fcmToken: { in: invalid } } });
}
