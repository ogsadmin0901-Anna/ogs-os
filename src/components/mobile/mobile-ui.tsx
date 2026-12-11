"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";

// Khối giao diện dùng chung cho các màn điện thoại (OGS-64): nút chính cao ≥ 44 px, ô nhập chữ 16 px (Safari iOS không tự phóng
// to khi gõ), màn toàn khung (Chi tiết việc) và tấm trượt từ đáy (Đổi trạng thái / Thêm bằng chứng). Hộp thoại portal ra body.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export const M_BTN_PRIMARY = `inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[15px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`;
export const M_BTN_SECONDARY = `inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-[15px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`;
export const M_INPUT = "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-[16px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-red-400";
export const M_TEXTAREA = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[16px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-red-400";

/** Esc chỉ đóng lớp trên cùng (tấm trượt đè lên màn chi tiết). */
const layerStack: symbol[] = [];

function useLayer(onClose: () => void) {
  // Đăng ký 1 lần lúc mở (thứ tự lớp không đổi khi lớp dưới vẽ lại); luôn gọi onClose mới nhất.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const id = Symbol("mobile-layer");
    layerStack.push(id);
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || layerStack[layerStack.length - 1] !== id) return;
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      const i = layerStack.indexOf(id);
      if (i !== -1) layerStack.splice(i, 1);
    };
  }, []);
}

/** Màn toàn khung (portal): thanh trên có nút Quay lại 44 px, thân cuộn dọc, thanh nút cố định ở đáy (nếu có). */
export function MobileScreen({
  title,
  onClose,
  footer,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("components.mobile.mobileUi");
  const ref = useFocusTrap<HTMLDivElement>({ active: true });
  const titleId = useId();
  useLayer(onClose);
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-slate-50 animate-in slide-in-from-right"
    >
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-1.5">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("quayLai")}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 ${FOCUS_RING}`}
        >
          <ArrowLeft size={20} aria-hidden />
        </button>
        <div id={titleId} className="min-w-0 flex-1 truncate text-[14px] font-semibold text-slate-700">
          {title}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{children}</div>
      {footer && <div className="shrink-0 border-t border-slate-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">{footer}</div>}
    </div>,
    document.body,
  );
}

/** Tấm trượt từ đáy (portal) — bấm nền / Esc / nút X để đóng (trừ khi đang gửi). */
export function MobileSheet({
  title,
  onClose,
  busy,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Đang gửi → không đóng được. */
  busy?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("components.mobile.mobileUi");
  const ref = useFocusTrap<HTMLDivElement>({ active: true });
  const titleId = useId();
  const close = () => {
    if (!busy) onClose();
  };
  useLayer(close);
  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col justify-end">
      <div aria-hidden className="absolute inset-0 bg-black/30" onClick={close} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative max-h-[90dvh] overflow-y-auto overflow-x-hidden rounded-t-2xl bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-2xl animate-in slide-in-from-bottom md:mx-auto md:mb-6 md:w-[440px] md:rounded-2xl"
      >
        <div className="flex items-center gap-2">
          <h2 id={titleId} className="min-w-0 flex-1 text-[16px] font-semibold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label={t("dong")}
            className={`-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50 ${FOCUS_RING}`}
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="mt-1">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
