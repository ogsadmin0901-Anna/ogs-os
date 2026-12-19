import { notificationApiRoute } from "@/lib/notifications/notification-api";
import { countUnread, markAllNotificationsRead } from "@/lib/notifications/notification-server";

export const dynamic = "force-dynamic";

/** POST /api/v1/notifications/read-all — đánh dấu mọi thông báo chưa đọc của người gọi. Trả `{ data: { updated, unread_count } }`. */
export const POST = notificationApiRoute(async ({ session }) => {
  const updated = await markAllNotificationsRead(session.user);
  return { updated, unread_count: await countUnread(session.user) };
});
