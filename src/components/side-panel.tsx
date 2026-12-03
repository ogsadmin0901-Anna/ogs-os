"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/hooks/use-focus-trap";

interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
  width?: string;
  /** Bề rộng tối đa; mặc định 90vw. Panel cần mở toàn màn điện thoại truyền "max-w-full sm:max-w-[90vw]". */
  maxWidth?: string;
}

// Stack các panel đang mở: chỉ panel TRÊN CÙNG (mở sau cùng) phản hồi Escape
// → tránh đóng luôn panel cha khi mở panel lồng bên trong.
const openPanelStack: symbol[] = [];

export function SidePanel({ open, onClose, title, headerExtra, children, width = "w-full sm:w-[45vw] sm:min-w-[480px]", maxWidth = "max-w-[90vw]" }: SidePanelProps) {
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  const titleId = useId();
  const idRef = useRef<symbol | null>(null);
  if (idRef.current === null) idRef.current = Symbol("side-panel");

  // Đăng ký vào stack khi mở; gỡ khi đóng/unmount.
  useEffect(() => {
    if (!open) return;
    const id = idRef.current!;
    openPanelStack.push(id);
    return () => {
      const i = openPanelStack.indexOf(id);
      if (i !== -1) openPanelStack.splice(i, 1);
    };
  }, [open]);

  // Close on Escape — chỉ khi là panel trên cùng.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      // Esc đã được hộp xác nhận / menu phía trên dùng (preventDefault) → không đóng panel theo.
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && openPanelStack[openPanelStack.length - 1] === idRef.current) {
        onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  // Close on click backdrop only
  const backdropRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      // Only close when clicking directly on the backdrop, not on any portaled element
      if (e.target === backdropRef.current) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <>
      {/* Backdrop — click to close */}
      <div ref={backdropRef} className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px] transition-opacity" />

      {/* Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`fixed right-0 top-0 z-50 h-full ${width} ${maxWidth} overflow-hidden bg-white shadow-2xl transition-transform duration-300 animate-in slide-in-from-right`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <div id={titleId} className="text-[14px] font-semibold text-slate-800 truncate min-w-0 flex-1">{title}</div>
          <div className="flex items-center gap-2">
            {headerExtra}
            <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors" title="Close (Esc)" aria-label="Close (Esc)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
        </div>

        {/* Content — scrollable */}
        <div className="h-[calc(100%-52px)] overflow-y-auto">
          {children}
        </div>
      </div>
    </>,
    document.body,
  );
}
