import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";
import { isPushConfigured, sendPush } from "@/lib/push/fcm";
import { planChatPush, type ChatPushCandidate } from "@/lib/push/chat-push-model";
import { loadChatPushMessage, projectAreaReaders } from "@/lib/push/chat-push-data";
import { pushChatWebMessage } from "@/lib/push/chat-web-push";

// Gửi thông báo đẩy cho 1 tin chat vừa tạo (EXC-1436) — gọi từ sendMessage (src/actions/chat.ts) SAU khi trả lời người gửi (after()),
// nên chậm / lỗi FCM không làm chậm hay hỏng việc gửi tin. Ai nhận: lib/push/chat-push-model.ts. Mã FCM hỏng → xoá thiết bị.

const SEND_CONCURRENCY = 20;

/**
 * Xếp lịch đẩy cho tin `messageId` (không chờ). Ngoài request (script / job) → chạy nền luôn. Gửi cả 2 đường: FCM cho Ogs OS App
 * (giữ nguyên như cũ) và Web Push cho trình duyệt / app thêm vào màn hình chính (OGS-266 — lib/push/chat-web-push.ts).
 */
export function queueChatPush(messageId: string): void {
  const run = () =>
    Promise.all([
      pushChatMessage(messageId).catch((err) => console.error("[push] chat push failed:", err)),
      pushChatWebMessage(messageId).catch((err) => console.error("[web-push] chat push failed:", err)),
    ]);
  try {
    after(run);
  } catch {
    void run();
  }
}

export async function pushChatMessage(messageId: string): Promise<void> {
  if (!isPushConfigured()) return;
  const msg = await loadChatPushMessage(messageId);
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
