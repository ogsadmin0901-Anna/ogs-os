"use client";

import { Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { AppSidebar, AppSidebarLive, type AppShellProps } from "@/components/sidebar";

// Menu ☰ trên mobile (OGS-71, Mockup 00.4): sidebar trượt từ trái, phủ nền tối; bấm nền / ✕ / Esc / chọn mục / đổi trang → đóng.
// Thay thanh điều hướng đáy màn hình cũ. Đổi trang thì header tự đóng (trạng thái mở gắn với đường dẫn lúc mở).

export function MobileNavDrawer({ open, onClose, shell }: { open: boolean; onClose: () => void; shell: AppShellProps }) {
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] md:hidden">
      <button type="button" aria-label="Đóng menu" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label="Menu" className="absolute inset-y-0 left-0 flex max-w-[85vw] animate-in slide-in-from-left duration-200">
        <Suspense fallback={<AppSidebar {...shell} search="" onNavigate={onClose} />}>
          <AppSidebarLive {...shell} onNavigate={onClose} />
        </Suspense>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng menu"
          className="absolute -right-11 top-3 flex h-8 w-8 items-center justify-center rounded-md bg-white/90 text-slate-700 shadow"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}
