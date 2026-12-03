"use client";

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { DEFAULT_COLOR_MODE, isColorMode, type CalendarColorMode } from "./calendar-colors";

// "Tô màu theo" của người xem — nhớ trên máy (localStorage, bọc try/catch; bị chặn thì nhớ trong tab). Server / lúc hydrate
// = mặc định (Epic) → không lệch HTML. Khối lịch / chip hạn chót đọc qua context để không phải truyền prop qua lưới.

const STORAGE_KEY = "space-calendar:color-mode";
const CHANGE_EVENT = "space-calendar:color-mode-change";
let memoryMode: CalendarColorMode | null = null;

function readMode(): CalendarColorMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isColorMode(stored)) return stored;
  } catch {
    // localStorage bị chặn → dùng bản nhớ trong tab.
  }
  return memoryMode ?? DEFAULT_COLOR_MODE;
}

function writeMode(mode: CalendarColorMode): void {
  memoryMode = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Bị chặn → chỉ nhớ trong tab.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function useStoredColorMode(): [CalendarColorMode, (mode: CalendarColorMode) => void] {
  const mode = useSyncExternalStore(subscribe, readMode, () => DEFAULT_COLOR_MODE);
  const set = useCallback((next: CalendarColorMode) => writeMode(next), []);
  return [mode, set];
}

export const CalendarColorModeContext = createContext<CalendarColorMode>(DEFAULT_COLOR_MODE);

export function useCalendarColorMode(): CalendarColorMode {
  return useContext(CalendarColorModeContext);
}
