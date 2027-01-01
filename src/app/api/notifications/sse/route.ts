import { db } from "@/lib/db";
import { getActiveRouteSession } from "@/lib/require-auth";
import { visibleNotificationWhere } from "@/lib/notification-visibility";
import { ensureChatPubSub, subscribeNotifications, subscribeResync } from "@/lib/chat-pubsub";
import { createSseResponse, watchActiveUser } from "@/lib/sse-stream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const COUNT_DEBOUNCE_MS = 150;
const PUBSUB_WAIT_MS = 2_000;

/**
 * LEGACY — kept only for tabs still running a bundle from before the single
 * realtime stream (they reconnect here until reloaded). Current clients get
 * `notification_count` events from /api/chat/sse instead.
 */
export async function GET(request: Request) {
  // Not auth(): the 30-day JWT survives locking/deleting the account.
  const session = await getActiveRouteSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const userId = session.user.id;
  const reader = session.user;

  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    ensureChatPubSub().catch((err) => console.error("[notif-sse] pub-sub unavailable:", err)),
    new Promise<void>((resolve) => {
      waitTimer = setTimeout(resolve, PUBSUB_WAIT_MS);
    }),
  ]);
  clearTimeout(waitTimer);

  return createSseResponse(request.signal, async (sink) => {
    let pending: ReturnType<typeof setTimeout> | null = null;
    const sendCount = async () => {
      try {
        // OGS-146 / OGS-180: chỉ đếm thông báo còn hiện (space loại Dự án bị chặn, dự án Riêng tư, HR & FIN).
        const visible = await visibleNotificationWhere(reader);
        const count = await db.notification.count({ where: { userId, read: false, AND: [visible] } });
        sink.send({ count });
      } catch (err) {
        console.error("[notif-sse] count failed:", err);
      }
    };
    const pushCount = () => {
      if (pending || sink.closed) return;
      pending = setTimeout(() => {
        pending = null;
        if (!sink.closed) void sendCount();
      }, COUNT_DEBOUNCE_MS);
    };

    const unsubs = [
      subscribeNotifications((event) => {
        if (event.userId === userId) pushCount();
      }),
      subscribeResync(pushCount),
      // Locked / deleted / password reset (OGS-236) while the stream is open → close it (a reconnect then gets 401).
      watchActiveUser(sink, userId, undefined, session.loginSessionId),
    ];
    await sendCount();

    return () => {
      if (pending) clearTimeout(pending);
      for (const unsub of unsubs) unsub();
    };
  });
}
