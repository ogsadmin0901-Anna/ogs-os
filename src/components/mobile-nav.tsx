"use client";

import { Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { AppSidebar, AppSidebarLive, type AppShellProps } from "@/components/sidebar";
import { useTranslations } from "next-intl";
import { OPEN_FEEDBACK_EVENT } from "@/components/feedback-widget";
import { InstallAppMenuItem } from "@/components/pwa/pwa-client";

// Menu chính trên điện thoại (OGS-71, Mockup 00.4) — mở từ mục "Trang chủ" của thanh đáy (OGS-113; trước là "Thêm" — OGS-74): sidebar
// 01–09 (hiện theo quyền) + mục Lịch riêng + menu tài khoản (hồ sơ, đổi ngôn ngữ, trang cũ, space, đăng xuất) trượt từ trái, phủ nền
// tối; bấm nền / ✕ / Esc / chọn mục / đổi trang → đóng.
// Nút ✕ nằm TRONG khung menu (góc phải trên) — trước đây nằm ngoài mép phải nên đè nút "+ Tạo nhanh" của thanh trên.
// Thêm 2 mục chỉ có trên điện thoại: Gửi góp ý (nút tròn góc màn hình bị ẩn để không trùng nút tạo nhanh) và Cài app.

const EXTRA_ITEM =
  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[14px] text-os-muted transition-colors hover:bg-os-page hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";

export function MobileNavDrawer({ open, onClose, shell }: { open: boolean; onClose: () => void; shell: AppShellProps }) {
  const t = useTranslations("components.mobileNav");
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
      <button type="button" aria-label={t("dongMenu")} tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("menu")}
        className="absolute inset-y-0 left-0 flex w-[min(300px,85vw)] flex-col bg-os-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-left duration-200"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("dongMenu")}
          className="absolute right-2 top-[calc(env(safe-area-inset-top)+8px)] z-10 flex h-11 w-11 items-center justify-center rounded-lg text-os-muted hover:bg-os-page hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
        >
          <X size={20} aria-hidden />
        </button>
        <div className="min-h-0 flex-1">
          <Suspense fallback={<AppSidebar {...shell} search="" onNavigate={onClose} showCalendar className="w-full [&>div:first-child]:pr-12" />}>
            <AppSidebarLive {...shell} onNavigate={onClose} showCalendar className="w-full [&>div:first-child]:pr-12" />
          </Suspense>
        </div>
        <div className="shrink-0 space-y-0.5 border-t border-os-line px-3 py-2">
          {/* OGS-166: menu V6.3 đã có mục "Gửi góp ý" trong danh sách → không lặp lại ở đây. */}
          {!shell.v63Tabs && (
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new Event(OPEN_FEEDBACK_EVENT));
              }}
              className={EXTRA_ITEM}
            >
              <MessageSquarePlus size={16} strokeWidth={1.5} className="shrink-0" aria-hidden />
              {t("guiGopY")}
            </button>
          )}
          <InstallAppMenuItem className={EXTRA_ITEM} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
