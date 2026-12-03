"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type RefCallback } from "react";

// Hook nhỏ cho lịch — đều dùng useSyncExternalStore: server render giá trị mặc định,
// client đọc giá trị thật SAU hydrate → không lệch HTML (giờ hiện tại, localStorage, media query).

const MINUTE_MS = 60 * 1000;

function currentMinute(): number {
  return Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
}

function subscribeMinute(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    // Hẹn đúng đầu phút kế tiếp (+50ms cho chắc đã sang phút mới).
    timer = setTimeout(() => {
      onChange();
      schedule();
    }, MINUTE_MS - (Date.now() % MINUTE_MS) + 50);
  };
  schedule();
  return () => clearTimeout(timer);
}

const serverNull = () => null;

/** Thời điểm hiện tại làm tròn xuống phút (ms) — null khi đang render ở server / lúc hydrate. */
export function useNowMinute(): number | null {
  return useSyncExternalStore(subscribeMinute, currentMinute, serverNull);
}

// ---- Cờ bật / tắt lưu localStorage (bọc try/catch — ẩn danh / bị chặn vẫn đổi được trong tab) ----

const FLAG_EVENT = "space-calendar:flag-change";
/** Dự phòng khi localStorage không dùng được: nhớ tạm trong bộ nhớ của tab. */
const memoryFlags = new Map<string, boolean>();

function readFlag(key: string, fallback: boolean): boolean {
  const memory = memoryFlags.get(key) ?? fallback;
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? memory : stored === "1";
  } catch {
    return memory;
  }
}

function writeFlag(key: string, value: boolean): void {
  memoryFlags.set(key, value);
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Bị chặn → chỉ nhớ trong tab (memoryFlags).
  }
  window.dispatchEvent(new Event(FLAG_EVENT));
}

function subscribeFlags(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(FLAG_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(FLAG_EVENT, onChange);
  };
}

/** Cờ của người xem (nhớ giữa các lần mở trang). Server / lúc hydrate: `fallback`. */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(
    subscribeFlags,
    () => readFlag(key, fallback),
    () => fallback,
  );
  const set = useCallback((next: boolean) => writeFlag(key, next), [key]);
  return [value, set];
}

// ---- Media query ----

/** Khớp media query; server / lúc hydrate trả `serverValue`. */
export function useMediaQuery(query: string, serverValue: boolean): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

/** Giá trị trễ `delayMs` sau lần đổi cuối (ô tìm kiếm). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** Chiều cao hiện tại của 1 phần tử (ResizeObserver) — null khi chưa đo (SSR / trước khi gắn ref). */
export function useElementHeight<T extends HTMLElement>(): [RefCallback<T>, number | null] {
  const [height, setHeight] = useState<number | null>(null);
  const ref = useCallback((el: T | null) => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setHeight(Math.round(entry.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, height];
}
