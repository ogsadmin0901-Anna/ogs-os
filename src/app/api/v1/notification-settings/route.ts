import { notificationApiRoute, NotificationApiError, readJsonObject } from "@/lib/notifications/notification-api";
import { loadNotificationSettings, saveNotificationSettings } from "@/lib/notifications/notification-access";
import { parseSettingsPatch, toSettingsApi } from "@/lib/notifications/notification-model";

export const dynamic = "force-dynamic";

/** GET /api/v1/notification-settings — cài đặt của người gọi: assign / due / chat (mặc định true), approve / system luôn true. */
export const GET = notificationApiRoute(async ({ session }) => toSettingsApi(await loadNotificationSettings(session.user.id)));

/**
 * PATCH /api/v1/notification-settings — body `{ assign?, due?, chat? }` (true / false). approve / system = false, khoá lạ, giá trị
 * không phải true / false hoặc body trống → 422.
 */
export const PATCH = notificationApiRoute(async ({ session, request }) => {
  const parsed = parseSettingsPatch(await readJsonObject(request));
  if (!parsed.ok) throw new NotificationApiError(422, parsed.error);
  return toSettingsApi(await saveNotificationSettings(session.user.id, parsed.patch));
});
