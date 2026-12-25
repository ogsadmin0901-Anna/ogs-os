import "server-only";
import { after } from "next/server";
import webpush, { WebPushError } from "web-push";
import { db } from "@/lib/db";
import {
  buildNotificationWebPush,
  inQuietHours,
  isAgentRole,
  isAllowedPushEndpoint,
  isGoneStatus,
  isSensitiveSpace,
  isWebPushNotificationType,
  parseVapidConfig,
  type VapidConfig,
  type WebPushPayload,
} from "@/lib/push/web-push-model";

// Gửi thông báo đẩy Web Push (OGS-266) tới mọi máy đã bật của người nhận (bảng web_push_subscription). Luật thuần: web-push-model.ts.
// Khoá VAPID lấy từ môi trường máy chủ (KHÔNG ghi vào code): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (dạng mailto:…).
// Thiếu / sai → bỏ qua push + ghi log 1 lần; thông báo trong app vẫn chạy bình thường.
// - Không gửi cho tài khoản Agent (SYSTEM) và tài khoản đã khoá.
// - Đang trong giờ yên lặng của người nhận → không gửi, không gửi bù.
// - Máy chủ push trả 404 / 410 → xoá đăng ký đó.
// Gửi luôn chạy SAU khi trả lời người dùng (after()), lỗi push không làm hỏng việc chính.

const SEND_CONCURRENCY = 20;
const SEND_TIMEOUT_MS = 10_000;
/** Máy tắt lâu quá bấy nhiêu thì máy chủ push bỏ tin (thông báo trong app vẫn còn). */
const PUSH_TTL_SECONDS = 12 * 60 * 60;

interface WebPushState {
  config: VapidConfig | null | undefined;
  warned: boolean;
}

const g = globalThis as unknown as { __ogsWebPush?: WebPushState };
const state: WebPushState = (g.__ogsWebPush ??= { config: undefined, warned: false });

function config(): VapidConfig | null {
  if (state.config === undefined) state.config = parseVapidConfig(process.env);
  return state.config;
}

/** Khoá công khai VAPID cho trình duyệt đăng ký (null = máy chủ chưa cấu hình — thẻ "Thông báo trên điện thoại" báo chưa dùng được). */
export function webPushPublicKey(): string | null {
  return config()?.publicKey ?? null;
}

/** Đã đặt đủ 3 biến VAPID. Chưa → ghi log 1 lần / tiến trình. */
export function isWebPushConfigured(): boolean {
  if (config()) return true;
  if (!state.warned) {
    state.warned = true;
    console.warn("[web-push] Chưa cấu hình VAPID (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT) — bỏ qua thông báo đẩy Web Push.");
  }
  return false;
}

export interface WebPushJob {
  userId: string;
  payload: WebPushPayload;
}

export interface DeliverOptions {
  /** Bỏ qua giờ yên lặng (chỉ dùng cho nút "Gửi thử"). */
  ignoreQuietHours?: boolean;
  now?: Date;
}

/** Gửi ngay (chờ xong). Trả số lượt gửi thành công. */
export async function deliverWebPush(jobs: readonly WebPushJob[], options: DeliverOptions = {}): Promise<number> {
  const vapid = isWebPushConfigured() ? config() : null;
  if (!vapid || jobs.length === 0) return 0;
  const userIds = [...new Set(jobs.map((j) => j.userId))];
  const users = await db.user.findMany({
    where: { id: { in: userIds }, locked: false },
    select: { id: true, role: true, notificationSetting: { select: { quietStart: true, quietEnd: true } } },
  });
  const now = options.now ?? new Date();
  const allowed = new Set(
    users
      .filter((u) => !isAgentRole(u.role))
      .filter((u) => options.ignoreQuietHours || !inQuietHours(u.notificationSetting?.quietStart, u.notificationSetting?.quietEnd, now))
      .map((u) => u.id),
  );
  if (allowed.size === 0) return 0;

  const allSubs = await db.webPushSubscription.findMany({
    where: { userId: { in: [...allowed] } },
    select: { id: true, userId: true, endpoint: true, p256dh: true, auth: true },
  });
  // Đăng ký không trỏ tới máy chủ push Google / Apple (dữ liệu cũ trước khi siết luật) → không gửi, xoá luôn.
  const gone: string[] = allSubs.filter((s) => !isAllowedPushEndpoint(s.endpoint)).map((s) => s.id);
  const subs = allSubs.filter((s) => isAllowedPushEndpoint(s.endpoint));
  const byUser = new Map<string, typeof subs>();
  for (const sub of subs) byUser.set(sub.userId, [...(byUser.get(sub.userId) ?? []), sub]);
  const sends = jobs.flatMap((job) => (allowed.has(job.userId) ? (byUser.get(job.userId) ?? []).map((sub) => ({ sub, payload: job.payload })) : []));

  const delivered: string[] = [];
  for (let i = 0; i < sends.length; i += SEND_CONCURRENCY) {
    const batch = sends.slice(i, i + SEND_CONCURRENCY);
    await Promise.all(
      batch.map(async ({ sub, payload }) => {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
            vapidDetails: vapid,
            TTL: PUSH_TTL_SECONDS,
            urgency: "high",
            timeout: SEND_TIMEOUT_MS,
          });
          delivered.push(sub.id);
        } catch (err) {
          if (err instanceof WebPushError && isGoneStatus(err.statusCode)) {
            gone.push(sub.id);
            return;
          }
          const status = err instanceof WebPushError ? `HTTP ${err.statusCode}` : err instanceof Error ? err.message : String(err);
          console.error(`[web-push] gửi không được (${status})`);
        }
      }),
    );
  }
  if (gone.length > 0) await db.webPushSubscription.deleteMany({ where: { id: { in: gone } } });
  if (delivered.length > 0) await db.webPushSubscription.updateMany({ where: { id: { in: [...new Set(delivered)] } }, data: { lastUsedAt: now } });
  return delivered.length;
}

/** Xếp lịch gửi (không chờ) — chạy sau khi trả lời; ngoài request (script / job) → chạy nền luôn. */
export function queueWebPush(build: () => Promise<readonly WebPushJob[]>): void {
  const run = async () => {
    if (!isWebPushConfigured()) return;
    await deliverWebPush(await build());
  };
  const safe = () => run().catch((err) => console.error("[web-push] lỗi gửi:", err));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

/** Thông báo trong app vừa ghi (đã qua luật nhóm / quyền / việc Riêng tư của prepareNotification). */
export interface CreatedNotificationLike {
  id?: string | null;
  userId: string;
  type: string;
  title: string;
  message: string;
  link?: string | null;
  workItemId?: string | null;
}

/** Push kèm thông báo trong app: chỉ loại đẩy được (giao việc, hạn, duyệt / yêu cầu sửa, góp ý). Việc space HR / FIN → câu chung. */
export async function notificationWebPushJobs(rows: readonly CreatedNotificationLike[]): Promise<WebPushJob[]> {
  const pushable = rows.filter((r) => isWebPushNotificationType(r.type));
  if (pushable.length === 0) return [];
  const itemIds = [...new Set(pushable.flatMap((r) => (r.workItemId ? [r.workItemId] : [])))];
  const items =
    itemIds.length > 0
      ? await db.workItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, opsGroup: true, space: { select: { type: true, key: true } } } })
      : [];
  const sensitive = new Set(items.filter((i) => i.opsGroup !== null || isSensitiveSpace(i.space)).map((i) => i.id));
  return pushable.map((r) => ({
    userId: r.userId,
    payload: buildNotificationWebPush({ ...r, sensitive: !!r.workItemId && sensitive.has(r.workItemId) }),
  }));
}

/** Gọi sau khi ghi thông báo trong app (src/lib/notify.ts, nhắc hạn). Không chờ, không ném lỗi. */
export function queueNotificationWebPush(rows: readonly CreatedNotificationLike[]): void {
  if (!rows.some((r) => isWebPushNotificationType(r.type))) return;
  const copy = rows.map((r) => ({ ...r }));
  queueWebPush(() => notificationWebPushJobs(copy));
}
