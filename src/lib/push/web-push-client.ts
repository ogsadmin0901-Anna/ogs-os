// Web Push phía trình duyệt (OGS-266): đọc môi trường máy, xin quyền, đăng ký / huỷ đăng ký với service worker (public/sw.js).
// Không import code máy chủ. Gọi từ thẻ "Thông báo trên điện thoại" (components/profile/web-push-card.tsx).

import { isIos } from "@/lib/pwa/pwa-model";
import { base64UrlToBytes } from "@/lib/push/web-push-model";

export interface WebPushEnv {
  ios: boolean;
  standalone: boolean;
  hasPush: boolean;
  permission: NotificationPermission | "unsupported";
}

export function readWebPushEnv(): WebPushEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  const hasPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return {
    ios: isIos(navigator.userAgent, navigator.maxTouchPoints),
    standalone: window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true,
    hasPush,
    permission: "Notification" in window ? window.Notification.permission : "unsupported",
  };
}

const READY_TIMEOUT_MS = 10_000;

/**
 * Service worker của trang. Bản production đã đăng ký sẵn (PwaRegister); chưa có thì đăng ký luôn. `next dev` không đăng ký (cache file
 * JS của dev sẽ cũ) → null.
 */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing && process.env.NODE_ENV !== "production") return null;
  if (!existing) await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  // Chờ service worker chạy hẳn (pushManager.subscribe cần bản đang hoạt động).
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), READY_TIMEOUT_MS)),
  ]);
}

/** Đăng ký đang có của máy này (null = chưa bật / không hỗ trợ). */
export async function currentWebPushSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

export type SubscribeResult =
  | { ok: true; subscription: PushSubscriptionJSON }
  | { ok: false; reason: "denied" | "default" | "noWorker" | "failed" };

/**
 * Bấm "Bật thông báo": xin quyền (phải là lệnh đầu tiên trong lượt bấm — iPhone đòi), rồi đăng ký với máy chủ push của trình duyệt.
 * Khoá máy chủ đã đổi → huỷ đăng ký cũ, đăng ký lại.
 */
export async function subscribeThisDevice(vapidPublicKey: string): Promise<SubscribeResult> {
  const permission = await window.Notification.requestPermission();
  if (permission !== "granted") return { ok: false, reason: permission };
  const reg = await registration();
  if (!reg) return { ok: false, reason: "noWorker" };
  try {
    const key = base64UrlToBytes(vapidPublicKey);
    const old = await reg.pushManager.getSubscription();
    if (old && !sameKey(old, key)) await old.unsubscribe();
    const sub = (old && sameKey(old, key) ? old : null) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    return { ok: true, subscription: sub.toJSON() };
  } catch (err) {
    console.error("[web-push] không đăng ký được:", err);
    return { ok: false, reason: "failed" };
  }
}

/** Huỷ đăng ký trên máy này. Trả endpoint đã huỷ (để máy chủ xoá), null nếu chưa có. */
export async function unsubscribeThisDevice(): Promise<string | null> {
  const sub = await currentWebPushSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => false);
  return endpoint;
}

export const WEB_PUSH_PUBLIC_KEY_URL = "/api/notifications/web-push/public-key";

/**
 * Hỏi máy chủ khoá công khai VAPID lúc chạy (cần đăng nhập; không dùng NEXT_PUBLIC_). null = máy chủ chưa đặt khoá.
 * Lỗi mạng / phiên hết hạn → ném lỗi (thẻ giữ trạng thái cũ, lần sau hỏi lại).
 */
export async function fetchWebPushPublicKey(): Promise<string | null> {
  const res = await fetch(WEB_PUSH_PUBLIC_KEY_URL, { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { configured?: unknown; publicKey?: unknown };
  return body.configured === true && typeof body.publicKey === "string" && body.publicKey.length > 0 ? body.publicKey : null;
}
