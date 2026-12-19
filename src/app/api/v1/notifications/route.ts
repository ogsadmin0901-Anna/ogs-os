import { notificationApiRoute, NotificationApiError } from "@/lib/notifications/notification-api";
import { countUnread, listNotifications } from "@/lib/notifications/notification-server";
import {
  NOTIFICATION_API_MSG,
  NOTIFICATION_GROUP_INVALID,
  parseGroupParam,
  parseLimitParam,
  toNotificationApi,
} from "@/lib/notifications/notification-model";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/notifications?type=approve|assign|due|chat|system&limit=1..100 — thông báo của người gọi (mới nhất trước), chỉ thông báo
 * còn quyền xem. `type` lạ / `limit` sai → 422. Trả `{ data: { items, unread_count } }` (unread_count = mọi nhóm).
 */
export const GET = notificationApiRoute(async ({ session, request }) => {
  const params = request.nextUrl.searchParams;
  const group = parseGroupParam(params.get("type"));
  if (!group.ok) throw new NotificationApiError(422, NOTIFICATION_GROUP_INVALID);
  const limit = parseLimitParam(params.get("limit"));
  if (limit === null) throw new NotificationApiError(422, NOTIFICATION_API_MSG.limitInvalid);
  const [rows, unread] = await Promise.all([listNotifications(session.user, { group: group.group, limit }), countUnread(session.user)]);
  return { items: rows.map(toNotificationApi), unread_count: unread };
});
