"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { requirePermission } from "@/lib/rbac/require";
import { can } from "@/lib/rbac/can";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { listNotifications, markAllNotificationsRead, markNotificationRead } from "@/lib/notifications/notification-server";
import { loadNotificationSettings, saveNotificationSettings } from "@/lib/notifications/notification-access";
import {
  NOTIFICATION_GROUP_INVALID,
  parseGroupParam,
  parseSettingsPatch,
  toSettingsApi,
  type NotificationSettingsApi,
} from "@/lib/notifications/notification-model";

// Tạo thông báo từ server (sau khi action đã tự kiểm quyền): createNotification ở @/lib/notify (server-only).

/** Loại thông báo của tin admin gửi (sendNotification). Lịch sử "Đã gửi" chỉ hiện loại này. */
const ADMIN_MESSAGE_TYPE = "admin_message";
const MAX_RECIPIENTS = 1000;
const HISTORY_LIMIT = 500;
/** Các dòng của cùng 1 lần gửi được ghi trong 1 createMany → createdAt lệch nhau rất ít. */
const SAME_BATCH_MS = 2000;

/**
 * Thông báo mới nhất của người gọi cho chuông / trang /notifications (OGS-180: lọc theo nhóm — `group` trống / "all" = mọi nhóm).
 * Ẩn thông báo người gọi không còn quyền xem (OGS-146 space loại Dự án; OGS-180 dự án Riêng tư, HR & FIN).
 */
export async function getNotifications(group?: string | null) {
  const session = await requireAuth();
  const parsed = parseGroupParam(group);
  if (!parsed.ok) throw new ActionError(NOTIFICATION_GROUP_INVALID);
  return listNotifications(session.user, { group: parsed.group });
}

export async function markAsRead(id: string) {
  const session = await requireAuth();
  const notificationId = assertId(id, "Mã thông báo");

  // Chỉ đánh dấu noti của chính mình (id không thuộc user → không làm gì, không throw). Ghi read + read_at cùng lúc (OGS-180).
  await markNotificationRead(session.user, notificationId);

  revalidatePath("/notifications");
}

export async function markAllAsRead() {
  const session = await requireAuth();

  await markAllNotificationsRead(session.user);

  revalidatePath("/notifications");
}

/** Cài đặt thông báo trong app của người gọi (thẻ "Cài đặt thông báo" ở Hồ sơ — OGS-180). */
export async function getMyNotificationSettings(): Promise<NotificationSettingsApi> {
  const session = await requireAuth();
  return toSettingsApi(await loadNotificationSettings(session.user.id));
}

/** Bật / tắt nhóm Giao việc / Nhắc hạn / Chat của người gọi. Duyệt, Hệ thống luôn bật (gửi false → lỗi). */
export async function updateMyNotificationSettings(patch: Record<string, unknown>): Promise<NotificationSettingsApi> {
  const session = await requireAuth();
  const body = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const parsed = parseSettingsPatch(body);
  if (!parsed.ok) throw new ActionError(parsed.error);
  return toSettingsApi(await saveNotificationSettings(session.user.id, parsed.patch));
}

/** Xoá 1 thông báo của chính mình (id không thuộc mình → không làm gì). */
export async function deleteNotification(id: string) {
  const session = await requireAuth();
  const notificationId = assertId(id, "Mã thông báo");
  await db.notification.deleteMany({ where: { id: notificationId, userId: session.user.id } });
  revalidatePath("/notifications");
}

/** Xoá mọi thông báo ĐÃ ĐỌC của mình. */
export async function deleteReadNotifications(): Promise<{ deleted: number }> {
  const session = await requireAuth();
  const { count } = await db.notification.deleteMany({ where: { userId: session.user.id, read: true } });
  revalidatePath("/notifications");
  return { deleted: count };
}

/** Link của tin admin: đường dẫn nội bộ ("/…", không phải "//host") hoặc URL http(s). */
const broadcastLink = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^\/(?![/\\])/.test(v) || /^https?:\/\/[^\s]+$/i.test(v), "Link phải là đường dẫn nội bộ (/…) hoặc URL http(s)");

const sendNotificationSchema = z.object({
  title: z.string().trim().min(1, "Tiêu đề bắt buộc").max(255),
  message: z.string().trim().min(1, "Nội dung bắt buộc").max(5000),
  link: broadcastLink.optional(),
  target: z.enum(["all", "selected"]),
  userIds: z.array(z.string().min(1).max(40)).max(MAX_RECIPIENTS).optional(),
});

// Admin: send notification to specific users or all
export async function sendNotification(data: z.input<typeof sendNotificationSchema>) {
  await requirePermission("notifications.send");
  const input = parseInput(sendNotificationSchema, data);

  // Chỉ gửi cho user còn tồn tại và chưa bị khoá (id lạ bị bỏ qua thay vì lỗi FK).
  const recipients = await db.user.findMany({
    where: input.target === "all" ? { locked: false } : { id: { in: [...new Set(input.userIds ?? [])] }, locked: false },
    select: { id: true },
  });
  if (recipients.length === 0) throw new ActionError("No recipients selected");

  await db.notification.createMany({
    data: recipients.map(({ id }) => ({
      userId: id,
      type: ADMIN_MESSAGE_TYPE,
      title: input.title,
      message: input.message,
      link: input.link || null,
    })),
  });

  return { sent: recipients.length };
}

interface SentNotificationGroup {
  type: string;
  title: string;
  message: string;
  link: string | null;
  createdAt: Date;
  recipients: { id: string; name: string; read: boolean }[];
}

// Admin: lịch sử tin admin đã gửi (gom theo title + message + thời điểm gửi).
// CHỈ loại admin_message — thông báo cá nhân khác (mention, bình luận, lịch…) chứa nội dung của space / item mà người xem
// có thể không được thấy, nên không bao giờ trả ở đây.
export async function getSentNotifications(): Promise<SentNotificationGroup[]> {
  const session = await requireAuth();
  if (!(await can(session.user.id, "notifications.view"))) return [];

  const notifications = await db.notification.findMany({
    where: { type: ADMIN_MESSAGE_TYPE },
    select: { type: true, title: true, message: true, link: true, read: true, createdAt: true, user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
  });

  const groups: SentNotificationGroup[] = [];
  for (const n of notifications) {
    const existing = groups.find(
      (g) => g.title === n.title && g.message === n.message && Math.abs(g.createdAt.getTime() - n.createdAt.getTime()) < SAME_BATCH_MS,
    );
    if (existing) {
      existing.recipients.push({ id: n.user.id, name: n.user.name, read: n.read });
    } else {
      groups.push({
        type: n.type,
        title: n.title,
        message: n.message,
        link: n.link,
        createdAt: n.createdAt,
        recipients: [{ id: n.user.id, name: n.user.name, read: n.read }],
      });
    }
  }

  return groups;
}
