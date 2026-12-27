"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { deliverWebPush, isWebPushConfigured } from "@/lib/push/web-push";
import {
  WEB_PUSH_ENDPOINT_MAX,
  WEB_PUSH_ICON,
  WEB_PUSH_MAX_DEVICES_PER_USER,
  UNSUPPORTED_PUSH_SERVICE,
  cleanUserAgent,
  isAgentRole,
  isAllowedPushEndpoint,
  parseQuietHours,
  webPushSubscriptionSchema,
} from "@/lib/push/web-push-model";

// Thông báo trên điện thoại — Web Push (OGS-266). Ai đăng nhập cũng tự bật / tắt cho máy của mình; tài khoản Agent không đăng ký được.
// Công tắc loại (Giao việc / Hạn việc / Chat) dùng chung updateMyNotificationSettings (actions/notifications.ts).

const AGENT_DENIED = "Tài khoản Agent không nhận thông báo đẩy";
const PUSH_NOT_CONFIGURED = "Máy chủ chưa bật thông báo đẩy — nhờ quản trị đặt khoá VAPID";
const INVALID_SUBSCRIPTION = "Đăng ký thông báo của máy này không hợp lệ — tải lại trang rồi bật lại";

function endpointOf(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= WEB_PUSH_ENDPOINT_MAX ? value : null;
}

/** Lưu đăng ký Web Push của máy đang dùng (endpoint đã có — vd máy dùng chung vừa đổi tài khoản — thì chuyển sang người gọi). */
export async function registerWebPushDevice(input: { subscription: unknown; userAgent?: unknown }): Promise<{ ok: true }> {
  const session = await requireAuth();
  if (isAgentRole(session.user.role)) throw new ActionError(AGENT_DENIED);
  if (!isWebPushConfigured()) throw new ActionError(PUSH_NOT_CONFIGURED);
  const parsed = webPushSubscriptionSchema.safeParse(input?.subscription);
  if (!parsed.success) {
    const endpoint = (input?.subscription as { endpoint?: unknown } | null | undefined)?.endpoint;
    const badHost = typeof endpoint === "string" && /^https:\/\//i.test(endpoint.trim()) && !isAllowedPushEndpoint(endpoint.trim());
    throw new ActionError(badHost ? UNSUPPORTED_PUSH_SERVICE : INVALID_SUBSCRIPTION);
  }
  const { endpoint, keys } = parsed.data;
  const userId = session.user.id;
  const userAgent = cleanUserAgent(input?.userAgent);
  await db.webPushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent, lastUsedAt: new Date() },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth, userAgent, lastUsedAt: new Date() },
  });
  // Giữ tối đa WEB_PUSH_MAX_DEVICES_PER_USER máy — bỏ máy lâu không dùng nhất.
  const extra = await db.webPushSubscription.findMany({
    where: { userId },
    orderBy: [{ lastUsedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    skip: WEB_PUSH_MAX_DEVICES_PER_USER,
    select: { id: true },
  });
  if (extra.length > 0) await db.webPushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  return { ok: true };
}

/** Tắt thông báo đẩy cho máy đang dùng (chỉ xoá đăng ký của chính mình). */
export async function unregisterWebPushDevice(endpoint: unknown): Promise<{ ok: true }> {
  const session = await requireAuth();
  const value = endpointOf(endpoint);
  if (value) await db.webPushSubscription.deleteMany({ where: { endpoint: value, userId: session.user.id } });
  return { ok: true };
}

/**
 * Máy này (endpoint trình duyệt đang giữ) có đang nhận thông báo của người gọi không. Máy dùng chung mà người khác đã bật → false
 * (thẻ hiện "Chưa bật", bấm Bật sẽ chuyển máy về người gọi).
 */
export async function isMyWebPushDevice(endpoint: unknown): Promise<boolean> {
  const session = await requireAuth();
  const value = endpointOf(endpoint);
  if (!value) return false;
  return (await db.webPushSubscription.count({ where: { endpoint: value, userId: session.user.id } })) > 0;
}

/** Gửi thử 1 thông báo tới mọi máy đã bật của người gọi (bỏ qua giờ yên lặng). Trả số máy đã gửi được. */
export async function sendTestWebPush(): Promise<{ sent: number }> {
  const session = await requireAuth();
  if (isAgentRole(session.user.role)) throw new ActionError(AGENT_DENIED);
  if (!isWebPushConfigured()) throw new ActionError(PUSH_NOT_CONFIGURED);
  const sent = await deliverWebPush(
    [
      {
        userId: session.user.id,
        payload: {
          title: "Thông báo thử",
          body: "Điện thoại này đã nhận được thông báo của Ogs OS",
          url: "/profile#thong-bao-tren-dien-thoai",
          tag: "web-push-test",
          icon: WEB_PUSH_ICON,
          renotify: true,
        },
      },
    ],
    { ignoreQuietHours: true },
  );
  return { sent };
}

/** Giờ yên lặng của người gọi ("HH:mm" giờ Việt Nam; cả hai trống = không dùng). */
export async function getMyQuietHours(): Promise<{ start: string | null; end: string | null }> {
  const session = await requireAuth();
  const row = await db.notificationSetting.findUnique({ where: { userId: session.user.id }, select: { quietStart: true, quietEnd: true } });
  return { start: row?.quietStart ?? null, end: row?.quietEnd ?? null };
}

/** Lưu giờ yên lặng (áp cho mọi loại push, không gửi bù; thông báo trong app vẫn ghi). */
export async function updateMyQuietHours(input: { start?: unknown; end?: unknown }): Promise<{ start: string | null; end: string | null }> {
  const session = await requireAuth();
  const parsed = parseQuietHours(input?.start, input?.end);
  if (!parsed.ok) throw new ActionError(parsed.error);
  const row = await db.notificationSetting.upsert({
    where: { userId: session.user.id },
    create: { userId: session.user.id, quietStart: parsed.start, quietEnd: parsed.end },
    update: { quietStart: parsed.start, quietEnd: parsed.end },
    select: { quietStart: true, quietEnd: true },
  });
  return { start: row.quietStart, end: row.quietEnd };
}
