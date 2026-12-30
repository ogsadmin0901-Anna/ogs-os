"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (el) =>
      el.offsetParent !== null ||
      el.getClientRects().length > 0 ||
      el === document.activeElement,
  );
}

interface UseFocusTrapOptions {
  /** Whether the trap is active (i.e. the modal is open). */
  active: boolean;
  /**
   * Optional preferred element to focus on open. When omitted, the first
   * focusable element is focused, falling back to the container itself.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Small, dependency-free focus trap for hand-rolled modal/panel overlays.
 *
 * On open it moves focus into the container (preferred element, otherwise the
 * first focusable element, otherwise the container). While active it wraps Tab
 * / Shift+Tab at the edges. On close it returns focus to whatever element was
 * focused before the trap activated (usually the trigger), without scrolling
 * the page.
 *
 * This is purely additive: it does not render anything and does not affect
 * mouse behavior, styling, or open/close logic.
 */
export function useFocusTrap<T extends HTMLElement>({
  active,
  initialFocusRef,
}: UseFocusTrapOptions): RefObject<T | null> {
  const containerRef = useRef<T | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // Move focus in on open, restore it on close/unmount.
  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    // autoFocus trong nội dung có thể đã kéo focus vào container trước khi effect chạy →
    // khi đó KHÔNG coi phần tử bên trong là "nơi trả focus" và KHÔNG ghi đè focus đó.
    const active0 = document.activeElement;
    const focusAlreadyInside = active0 instanceof HTMLElement && container.contains(active0);
    previouslyFocusedRef.current =
      active0 instanceof HTMLElement && !focusAlreadyInside ? active0 : null;

    // Defer to allow the portal content to mount before focusing.
    const raf = requestAnimationFrame(() => {
      if (container.contains(document.activeElement)) return;
      const preferred = initialFocusRef?.current;
      if (preferred) {
        preferred.focus();
        return;
      }
      const focusable = getFocusable(container);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        if (!container.hasAttribute("tabindex")) {
          container.setAttribute("tabindex", "-1");
        }
        container.focus();
      }
    });

    return () => {
      cancelAnimationFrame(raf);
      const toRestore = previouslyFocusedRef.current;
      if (toRestore && toRestore.isConnected && typeof toRestore.focus === "function") {
        // OGS-407: trả con trỏ về nút đã bấm mà KHÔNG cuộn trang (trang đang cuộn thì không nhảy về chỗ nút khi đóng khung).
        toRestore.focus({ preventScroll: true });
      }
    };
  }, [active, initialFocusRef]);

  // Trap Tab within the container while active.
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;

      const focusable = getFocusable(container);
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeEl = document.activeElement;

      // If focus has escaped the container, pull it back in.
      if (activeEl instanceof HTMLElement && !container.contains(activeEl)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && activeEl === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && activeEl === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [active]);

  return containerRef;
}
