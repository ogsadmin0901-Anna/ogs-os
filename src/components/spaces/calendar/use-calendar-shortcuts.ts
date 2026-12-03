"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

// Phím tắt kiểu Google Calendar: t = tuần này · j, n = tuần sau · k, p = tuần trước · c = tạo.
// Bỏ qua khi đang gõ (input / textarea / select / contenteditable), khi giữ Ctrl / ⌘ / Alt, khi đang mở popup.

export interface CalendarShortcutHandlers {
  onToday: () => void;
  onStep: (direction: 1 | -1) => void;
  onCreate: () => void;
}

/** Ô không nhận chữ (ô chọn người, nút…) → phím tắt vẫn chạy khi đang focus. */
const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const field = target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role=combobox], [role=listbox]");
  if (field instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(field.type);
  return field !== null;
}

/** Đang có popup / menu / ngăn kéo mở → để phím cho nó. */
function overlayOpen(): boolean {
  const overlays = document.querySelectorAll("[role=dialog], [role=alertdialog], [role=menu]");
  return Array.from(overlays).some((el) => el.getClientRects().length > 0);
}

export function useCalendarShortcuts(handlers: CalendarShortcutHandlers, enabled: boolean): void {
  const ref = useRef(handlers);
  useLayoutEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target) || overlayOpen()) return;
      const key = e.key.toLowerCase();
      const current = ref.current;
      if (key === "t") current.onToday();
      else if (key === "j" || key === "n") current.onStep(1);
      else if (key === "k" || key === "p") current.onStep(-1);
      else if (key === "c") current.onCreate();
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled]);
}
