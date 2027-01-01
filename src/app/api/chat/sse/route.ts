import { db } from "@/lib/db";
import { getActiveRouteSession } from "@/lib/require-auth";
import {
  ensureChatPubSub,
  subscribe,
  subscribeNotifications,
  subscribeResync,
  type ChatEvent,
} from "@/lib/chat-pubsub";
import { chatEventToWire, primeChannelAccess } from "@/lib/chat-realtime-server";
import { createSseResponse, watchActiveUser, type SseSink } from "@/lib/sse-stream";
import { NOTIFICATION_MESSAGE_MAX, type RealtimeEvent } from "@/lib/realtime-events";
import type { SpaceType } from "@prisma/client";
import { blockedProjectChannelIds } from "@/lib/chat-access";
import { blockedSpaceIds } from "@/lib/notification-visibility";
import { notificationItemWhereFor } from "@/lib/notifications/notification-access";
import { isNotificationInSpaces, notificationOutsideSpacesWhere } from "@/lib/rbac/project-gate-model";
import { parseTaskStatusEvent, taskEventVisible } from "@/lib/task-sync/task-status-sync-model";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Coalesce bursts of notification changes into one COUNT query. */
const COUNT_DEBOUNCE_MS = 150;
/**
 * Don't hold the stream hostage to a slow/locked pub-sub (re)connect: stream
 * anyway after this long — connect() fans a resync out to every open stream
 * once LISTEN is up, so clients catch up then.
 */
const PUBSUB_WAIT_MS = 2_000;

/**
 * THE realtime stream — chat + notification events for the signed-in user.
 * The browser opens exactly one of these (leader tab, see
 * src/lib/realtime-client.ts) and relays events to its other tabs.
 */
export async function GET(request: Request) {
  // Not auth(): the 30-day JWT survives locking/deleting the account. `request` → also accepts the Ogs OS App token (Bearer qmsm_…).
  const session = await getActiveRouteSession(request);
  if (!session) return new Response("Unauthorized", { status: 401 });
  const userId = session.user.id;

  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    ensureChatPubSub().catch((err) => {
      console.error("[chat-sse] pub-sub unavailable, streaming without it for now:", err);
    }),
    new Promise<void>((resolve) => {
      waitTimer = setTimeout(resolve, PUBSUB_WAIT_MS);
    }),
  ]);
  clearTimeout(waitTimer);

  return createSseResponse(request.signal, (sink) =>
    openRealtimeStream(sink, userId, session.user.blockedSpaceTypes, session.user.role, session.loginSessionId),
  );
}

const isHydratedEvent = (event: ChatEvent) => event.type === "new_message" || event.type === "edit_message";

async function openRealtimeStream(
  sink: SseSink,
  userId: string,
  blocked: readonly SpaceType[],
  role: string | null | undefined,
  loginSessionId: string | null,
): Promise<() => void> {
  const send = (event: RealtimeEvent) => sink.send(event);
  // OGS-146: thiếu quyền "Xem Dự án & Công việc" → bỏ tin của kênh dự án thuộc space bị chặn và thông báo trỏ vào space đó. Danh sách
  // nạp lại khi có kênh / space đổi (channel_changed) — không chặn gì (blocked = []) thì không truy vấn.
  let hiddenChannels: Promise<Set<string>> | null = null;
  let hiddenSpaces: Promise<string[]> | null = null;
  // Lỗi DB → không giữ lời hứa hỏng (lần sau nạp lại).
  const hiddenChannelSet = () =>
    (hiddenChannels ??= blockedProjectChannelIds(blocked)
      .then((ids) => new Set(ids))
      .catch((err: unknown) => {
        hiddenChannels = null;
        throw err;
      }));
  const hiddenSpaceIds = () =>
    (hiddenSpaces ??= blockedSpaceIds(blocked).catch((err: unknown) => {
      hiddenSpaces = null;
      throw err;
    }));
  const refreshHidden = () => {
    hiddenChannels = null;
    hiddenSpaces = null;
  };
  // Lets the client detect a stream that authenticated as someone else (account switch).
  send({ type: "session", userId });

  // Per-stream queue: hydration is async, so chain sends to keep NOTIFY order.
  let queue: Promise<void> = Promise.resolve();
  const enqueueChat = (event: ChatEvent) => {
    queue = queue
      .then(async () => {
        if (sink.closed) return;
        // OGS-314: việc đổi trạng thái — chỉ mã đi qua (máy nhận tự tải lại theo quyền mình); space bị chặn với người này → không gửi.
        if (event.type === "work_item_status") {
          const wire = parseTaskStatusEvent(event);
          if (!wire) return;
          if (blocked.length > 0 && !taskEventVisible(wire, await hiddenSpaceIds())) return;
          if (!sink.closed) send(wire);
          return;
        }
        if (blocked.length > 0) {
          if (event.type === "channel_changed") refreshHidden();
          if ((await hiddenChannelSet()).has(event.channelId)) return;
        }
        const wire = await chatEventToWire(userId, event);
        if (wire) send(wire);
      })
      .catch((err) => {
        console.error("[chat-sse] event dropped:", event.type, err);
        // The client would otherwise miss this message/edit until an unrelated resync.
        if (!sink.closed && isHydratedEvent(event)) send({ type: "resync" });
      });
  };

  let countTimer: ReturnType<typeof setTimeout> | null = null;
  const sendCount = async () => {
    try {
      // OGS-180: cùng luật ẩn với chuông — thêm thông báo về việc trong dự án Riêng tư / HR & FIN người này không còn xem được.
      const [outside, itemWhere] = await Promise.all([hiddenSpaceIds(), notificationItemWhereFor(userId, role)]);
      const count = await db.notification.count({ where: { userId, read: false, AND: [notificationOutsideSpacesWhere(outside), itemWhere] } });
      send({ type: "notification_count", count });
    } catch (err) {
      console.error("[chat-sse] notification count failed:", err);
    }
  };
  const pushCount = () => {
    if (countTimer || sink.closed) return;
    countTimer = setTimeout(() => {
      countTimer = null;
      if (!sink.closed) void sendCount();
    }, COUNT_DEBOUNCE_MS);
  };

  /** New bell notification → its title/message/link ride along (desktop popup). Own rows only (userId match). */
  const sendNotificationNew = async (notificationId: string) => {
    try {
      const row = await db.notification.findFirst({
        where: { id: notificationId, userId },
        select: { type: true, title: true, message: true, link: true, workItemId: true, workItem: { select: { spaceId: true } } },
      });
      if (sink.closed) return;
      if (!row) {
        send({ type: "notification_new", notificationId });
        return;
      }
      // OGS-146: thông báo trỏ vào space bị chặn → không bật popup (chuông cũng đã ẩn). Kiểm cả space của việc: link màn việc gọn
      // /my-work/<id> (OGS-242) không chứa id space.
      if (isNotificationInSpaces({ link: row.link, itemSpaceId: row.workItem?.spaceId }, await hiddenSpaceIds())) return;
      // OGS-180: thông báo về việc người này không còn xem được (dự án Riêng tư, HR & FIN) → không bật popup.
      if (row.workItemId) {
        const itemWhere = await notificationItemWhereFor(userId, role);
        if (Object.keys(itemWhere).length > 0 && (await db.notification.count({ where: { id: notificationId, AND: [itemWhere] } })) === 0) return;
      }
      if (sink.closed) return;
      send({
        type: "notification_new",
        notificationId,
        notificationType: row.type,
        title: row.title,
        message: row.message.slice(0, NOTIFICATION_MESSAGE_MAX),
        link: row.link,
      });
    } catch (err) {
      console.error("[chat-sse] notification hydrate failed:", err);
      if (!sink.closed) send({ type: "notification_new", notificationId });
    }
  };

  // Subscribe BEFORE the initial snapshot so nothing falls in between.
  const unsubs = [
    subscribe(enqueueChat),
    subscribeNotifications((event) => {
      if (event.userId !== userId) return;
      // Lời mời họp riêng tư: hộp ở góc trên bên phải tự tải lời mời (không phải thông báo chuông → không đổi số).
      if (event.type === "meeting_invite") {
        send({ type: "meeting_invite", recordingId: event.recordingId });
        return;
      }
      if (event.type === "notification_new") void sendNotificationNew(event.notificationId);
      pushCount();
    }),
    subscribeResync(() => {
      send({ type: "resync" });
      pushCount();
    }),
    // Locked / deleted / password reset (OGS-236) while the stream is open → tell the client, then close.
    // OGS-436: the CEO signed out this login session → same "session_ended".
    watchActiveUser(sink, userId, { type: "session_ended" } satisfies RealtimeEvent, loginSessionId),
  ];

  await Promise.all([
    primeChannelAccess(userId).catch((err) => console.error("[chat-sse] prime channel cache failed:", err)),
    sendCount(),
  ]);

  return () => {
    if (countTimer) clearTimeout(countTimer);
    for (const unsub of unsubs) unsub();
  };
}
