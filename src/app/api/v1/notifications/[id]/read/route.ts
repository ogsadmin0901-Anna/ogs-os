import { notificationApiRoute, NotificationApiError } from "@/lib/notifications/notification-api";
import { countUnread, markNotificationRead } from "@/lib/notifications/notification-server";
import { NOTIFICATION_API_MSG, toNotificationApi } from "@/lib/notifications/notification-model";
import { isId } from "@/lib/ids";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/notifications/:id/read — đánh dấu đã đọc (ghi read + read_at). Id không có / của người khác / đang bị ẩn theo quyền
 * → 404. Đã đọc rồi → giữ read_at cũ. Trả `{ data: { item, unread_count } }`.
 */
export const POST = notificationApiRoute<{ id: string }>(async ({ session, params }) => {
  if (!isId(params.id)) throw new NotificationApiError(404, NOTIFICATION_API_MSG.notFound);
  const row = await markNotificationRead(session.user, params.id);
  if (!row) throw new NotificationApiError(404, NOTIFICATION_API_MSG.notFound);
  return { item: toNotificationApi(row), unread_count: await countUnread(session.user) };
});
