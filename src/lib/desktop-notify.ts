/**
 * Desktop (OS-level) notifications via the browser Notification API — no
 * service worker / Web Push: popups only appear while an Ogs OS tab is open
 * (any tab, even in the background). Which events pop up: ./desktop-notify-rules.ts;
 * which tab shows them (exactly one): <DesktopNotifier/>.
 *
 * Everything degrades to a no-op where the API is missing or refuses the
 * constructor (iOS Safari outside an installed PWA, Chrome on Android which
 * only allows ServiceWorkerRegistration.showNotification, insecure origins).
 */

export type DesktopPermission = NotificationPermission | "unsupported";

export function desktopNotifySupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window && typeof window.Notification === "function";
}

export function getDesktopPermission(): DesktopPermission {
  if (!desktopNotifySupported()) return "unsupported";
  return window.Notification.permission;
}

/** Ask the user (must run inside a click handler). Supports the old callback-only Safari signature. */
export async function requestDesktopPermission(): Promise<DesktopPermission> {
  if (!desktopNotifySupported()) return "unsupported";
  try {
    const result = await new Promise<NotificationPermission>((resolve) => {
      const maybe = window.Notification.requestPermission(resolve);
      if (maybe && typeof maybe.then === "function") maybe.then(resolve, () => resolve(window.Notification.permission));
    });
    notifyPermissionListeners();
    return result;
  } catch (err) {
    console.error("[desktop-notify] permission request failed:", err);
    return getDesktopPermission();
  }
}

const permissionListeners = new Set<() => void>();
const notifyPermissionListeners = () => permissionListeners.forEach((listener) => listener());

/**
 * Re-render on permission changes: Permissions API `change` where supported,
 * plus focus / visibility (the user may have changed the site setting in
 * another window). For useSyncExternalStore.
 */
export function subscribeDesktopPermission(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  permissionListeners.add(listener);
  window.addEventListener("focus", listener);
  document.addEventListener("visibilitychange", listener);
  let status: PermissionStatus | null = null;
  let cancelled = false;
  try {
    navigator.permissions
      ?.query({ name: "notifications" as PermissionName })
      .then((result) => {
        if (cancelled) return;
        status = result;
        status.addEventListener("change", listener);
      })
      .catch(() => {}); // Permissions API without "notifications" (older Safari) → focus/visibility only
  } catch {
    /* synchronous TypeError on engines that reject the name → focus/visibility only */
  }
  return () => {
    cancelled = true;
    permissionListeners.delete(listener);
    window.removeEventListener("focus", listener);
    document.removeEventListener("visibilitychange", listener);
    status?.removeEventListener("change", listener);
  };
}

export interface DesktopNotificationInput {
  title: string;
  body?: string;
  icon?: string;
  /** Same tag → the OS replaces the previous popup instead of stacking a new one. */
  tag?: string;
  /** Where a click goes: internal path ("/chat/…") or http(s) URL. */
  url?: string;
  /** Alert again (sound / banner) when replacing a popup with the same tag. */
  renotify?: boolean;
  /** No OS sound. */
  silent?: boolean;
  /** Client-side navigation for internal paths (router.push); defaults to a full page load. */
  onNavigate?: (url: string) => void;
}

/** Popups this tab is showing, by tag — so they can be closed when the channel gets read. */
const openByTag = new Map<string, Notification>();

function openTarget(url: string, onNavigate?: (url: string) => void): void {
  // Chỉ cho http(s): chặn javascript:/data:… và "//host" (link trong thông báo là dữ liệu, không tin tưởng).
  let target: URL;
  try {
    target = new URL(url, window.location.origin);
  } catch {
    return;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return;
  if (target.origin !== window.location.origin) {
    window.open(target.href, "_blank", "noopener,noreferrer");
    return;
  }
  const path = `${target.pathname}${target.search}${target.hash}`;
  if (onNavigate) onNavigate(path);
  else window.location.assign(path);
}

/** Show an OS popup. Returns null (no-op) when unsupported, not permitted, or the browser refuses. */
export function showDesktopNotification(input: DesktopNotificationInput): Notification | null {
  if (getDesktopPermission() !== "granted") return null;
  const { title, body, icon, tag, url, renotify, silent, onNavigate } = input;
  // `renotify` is not in TS's DOM lib (not every engine has it) — and is only valid together with a tag.
  const options: NotificationOptions & { renotify?: boolean } = { body, icon, tag, silent, data: { url } };
  if (tag && renotify) options.renotify = true;
  let popup: Notification;
  try {
    popup = new window.Notification(title, options);
  } catch (err) {
    // e.g. Chrome Android: "Illegal constructor. Use ServiceWorkerRegistration.showNotification()".
    console.warn("[desktop-notify] Notification constructor unavailable:", err);
    return null;
  }
  if (tag) openByTag.set(tag, popup);
  popup.onclick = (event) => {
    event.preventDefault();
    try {
      window.focus();
    } catch {
      /* focus may be refused — navigation still happens */
    }
    if (url) openTarget(url, onNavigate);
    popup.close();
  };
  popup.onclose = () => {
    if (tag && openByTag.get(tag) === popup) openByTag.delete(tag);
  };
  return popup;
}

/** Close the popup with `tag` shown by this tab (e.g. the user just opened that channel). */
export function closeDesktopNotification(tag: string): void {
  const popup = openByTag.get(tag);
  if (!popup) return;
  openByTag.delete(tag);
  try {
    popup.close();
  } catch {
    /* already gone */
  }
}

// ─── Sound ─────────────────────────────────────────────────

const PING_MIN_GAP_MS = 1_500;
let audioCtx: AudioContext | null = null;
let lastPingAt = 0;

/**
 * Whether this tab may start audio without a gesture now (sticky user
 * activation). Unknown (no UserActivation API) → assume yes.
 */
export function canPlayNotifySound(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
}

/** Short, soft two-tone ping (Web Audio — no asset to load). Throttled; silently ignored when audio is blocked. */
export function playNotifySound(): void {
  const now = Date.now();
  if (now - lastPingAt < PING_MIN_GAP_MS) return;
  lastPingAt = now;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audioCtx ??= new Ctx();
    const ctx = audioCtx;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    gain.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.setValueAtTime(1320, t + 0.1);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + 0.42);
    osc.onended = () => gain.disconnect();
  } catch (err) {
    console.warn("[desktop-notify] sound failed:", err);
  }
}
