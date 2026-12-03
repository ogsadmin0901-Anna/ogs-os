/**
 * Per-DEVICE desktop-notification preferences (localStorage, per user — a
 * shared computer keeps each account's choice apart) + the "turn on
 * notifications" banner snooze. Every access is wrapped: storage may be
 * missing or throw (private mode, blocked site data) → defaults.
 */

import {
  DEFAULT_DESKTOP_NOTIFY_SETTINGS,
  parseDesktopNotifySettings,
  type DesktopNotifySettings,
} from "@/lib/desktop-notify-rules";

const settingsKey = (userId: string) => `arena-desktop-notify:${userId}`;
const bannerKey = (userId: string) => `arena-desktop-notify-banner:${userId}`;
/** Same-tab change signal (the `storage` event only reaches OTHER tabs). */
const CHANGE_EVENT = "arena-desktop-notify-change";
/** "Để sau" hides the banner this long. */
export const BANNER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn("[desktop-notify] could not save preference:", err);
    return false;
  }
}

/** Cache by raw string → stable object identity for useSyncExternalStore. */
let cached: { userId: string; raw: string | null; value: DesktopNotifySettings } | null = null;

export function loadDesktopNotifySettings(userId: string): DesktopNotifySettings {
  if (typeof window === "undefined" || !userId) return DEFAULT_DESKTOP_NOTIFY_SETTINGS;
  const raw = readStorage(settingsKey(userId));
  if (cached && cached.userId === userId && cached.raw === raw) return cached.value;
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null; // corrupted value → defaults
  }
  const value = parseDesktopNotifySettings(parsed);
  cached = { userId, raw, value };
  return value;
}

export function saveDesktopNotifySettings(userId: string, settings: DesktopNotifySettings): boolean {
  const ok = writeStorage(settingsKey(userId), JSON.stringify(settings));
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return ok;
}

/** Changes from this tab (CHANGE_EVENT) and from other tabs (`storage`). */
export function subscribeDesktopNotifyStore(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

export function isBannerSnoozed(userId: string, now = Date.now()): boolean {
  const until = Number(readStorage(bannerKey(userId)));
  return Number.isFinite(until) && until > now;
}

export function snoozeBanner(userId: string, now = Date.now()): void {
  writeStorage(bannerKey(userId), String(now + BANNER_SNOOZE_MS));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
