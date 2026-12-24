import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { visibleNotificationWhere, type NotificationReader } from "@/lib/notification-visibility";
import { LIST_LIMIT_DEFAULT, type NotificationGroup } from "@/lib/notifications/notification-model";

// Đọc / đánh dấu thông báo của CHÍNH người gọi (OGS-180) — dùng chung cho server action (chuông, trang /notifications) và API
// /api/v1/notifications. Mọi câu đều ràng userId = người gọi + lọc quyền lúc đọc (visibleNotificationWhere).

export const NOTIFICATION_ROW_SELECT = {
  id: true,
  type: true,
  category: true,
  title: true,
  message: true,
  context: true,
  link: true,
  read: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

export type NotificationRow = Prisma.NotificationGetPayload<{ select: typeof NOTIFICATION_ROW_SELECT }>;

async function mineWhere(reader: NotificationReader, extra: Prisma.NotificationWhereInput = {}): Promise<Prisma.NotificationWhereInput> {
  return { userId: reader.id, AND: [await visibleNotificationWhere(reader), extra] };
}

/** Thông báo mới nhất của người gọi (lọc theo nhóm nếu có; `unreadOnly` = chỉ chưa đọc — chip "Chưa đọc" của trang, OGS-254). */
export async function listNotifications(
  reader: NotificationReader,
  opts: { group?: NotificationGroup | null; unreadOnly?: boolean; limit?: number } = {},
): Promise<NotificationRow[]> {
  const extra: Prisma.NotificationWhereInput = {
    ...(opts.group ? { category: opts.group } : {}),
    ...(opts.unreadOnly ? { read: false } : {}),
  };
  return db.notification.findMany({
    where: await mineWhere(reader, extra),
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? LIST_LIMIT_DEFAULT,
    select: NOTIFICATION_ROW_SELECT,
  });
}

/** Số chưa đọc — chỉ đếm thông báo còn hiện. */
export async function countUnread(reader: NotificationReader): Promise<number> {
  return db.notification.count({ where: await mineWhere(reader, { read: false }) });
}

/**
 * Đánh dấu đã đọc 1 thông báo của người gọi. Không có / của người khác / đang bị ẩn theo quyền → null (API trả 404). Đã đọc rồi → giữ
 * nguyên read_at cũ.
 */
export async function markNotificationRead(reader: NotificationReader, id: string): Promise<NotificationRow | null> {
  const where = await mineWhere(reader, { id });
  const row = await db.notification.findFirst({ where, select: NOTIFICATION_ROW_SELECT });
  if (!row) return null;
  if (row.read && row.readAt) return row;
  await db.notification.updateMany({ where: { id: row.id, userId: reader.id, read: false }, data: { read: true, readAt: new Date() } });
  // Dòng cũ đã đọc mà thiếu read_at (trước khi đổi dữ liệu) → điền giờ tạo, như file SQL đổi dữ liệu.
  await db.notification.updateMany({ where: { id: row.id, userId: reader.id, readAt: null }, data: { readAt: row.createdAt } });
  return db.notification.findFirst({ where: { id: row.id, userId: reader.id }, select: NOTIFICATION_ROW_SELECT });
}

/** Đánh dấu mọi thông báo chưa đọc của người gọi là đã đọc. Trả số dòng đã đổi. */
export async function markAllNotificationsRead(reader: NotificationReader): Promise<number> {
  const { count } = await db.notification.updateMany({ where: { userId: reader.id, read: false }, data: { read: true, readAt: new Date() } });
  return count;
}
