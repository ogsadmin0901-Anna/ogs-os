"use client";

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";

// Popup nhỏ bám 1 nút trên thanh công cụ lịch (chọn tuần, lọc người): portal ra body, định vị bằng
// useDropdownPosition (không tràn viewport, tự lật / cuộn), giữ Tab bên trong, Esc / bấm ra ngoài để đóng,
// đóng xong trả focus về nút mở (khi focus không đi nơi khác).
// role="dialog" → phím tắt của lịch tạm dừng khi popup đang mở (use-calendar-shortcuts).

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

interface CalendarPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  /** Selector của phần tử nhận focus khi mở — mặc định phần tử focus được đầu tiên. */
  initialFocus?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
}

export function CalendarPopover({ anchorRef, label, initialFocus, onClose, className = "", children }: CalendarPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const { style } = useDropdownPosition(true, anchorRef, popoverRef);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;
    if (!popover) return;
    const first = (initialFocus ? popover.querySelector<HTMLElement>(initialFocus) : null) ?? focusables(popover)[0];
    first?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!popover.contains(target) && !anchor?.contains(target)) onCloseRef.current();
    };
    // Esc cả khi focus đã rơi ra ngoài popup (vd nút bên trong vừa bị gỡ).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      // Popup đã gỡ khỏi DOM → focus rơi về body: trả về nút mở. Focus đã sang chỗ khác (bấm nút khác) → giữ nguyên.
      const active = document.activeElement;
      if ((!active || active === document.body || popover.contains(active)) && anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchorRef, initialFocus]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !popoverRef.current) return;
    const items = focusables(popoverRef.current);
    if (items.length === 0) return;
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge) {
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0]).focus();
    }
  };

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={label}
      onKeyDown={onKeyDown}
      style={style}
      className={`flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_4px_16px_-2px_rgba(15,23,42,0.16),0_2px_4px_rgba(15,23,42,0.06)] ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}
