"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";

/**
 * Khung popup dùng chung cho Goal/KR: portal ra document.body (căn giữa toàn màn hình),
 * nền mờ bấm ra ngoài để đóng, Esc để đóng, giữ focus trong popup.
 * z-[60] như ConfirmDialog → nổi trên SidePanel (z-50), dropdown CustomSelect (9999) vẫn nổi trên popup.
 */
const noopSubscribe = () => () => {};

/** true chỉ sau khi hydrate ở client — server render null → không lệch HTML khi popup mở sẵn (VD ?create=1). */
function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

export function GoalModal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = "max-w-lg",
}: {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const t = useTranslations("components.goals.goalModal");
  const titleId = useId();
  const isClient = useIsClient();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open && isClient });
  // Popup được mount lúc mở → nhớ phần tử đang focus (nút mở) ngay khi render lần đầu,
  // TRƯỚC khi autoFocus kéo focus vào trong, để đóng popup thì trả focus về đó.
  const [returnFocusTo] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  // StrictMode (dev) chạy cleanup giả rồi chạy lại effect ngay → cờ alive bật lại trước frame sau
  // → chỉ trả focus khi popup THẬT SỰ đã đóng (không kéo focus khỏi ô autoFocus).
  const aliveRef = useRef(false);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      requestAnimationFrame(() => {
        if (!aliveRef.current && returnFocusTo?.isConnected) returnFocusTo.focus();
      });
    };
  }, [returnFocusTo]);

  useEffect(() => {
    if (!open) return;
    // Esc dùng để đóng dropdown bên trong (CustomSelect gọi preventDefault) → không đóng cả popup.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !isClient) return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex max-h-[90vh] w-full ${width} flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl`}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[15px] font-semibold text-slate-900">{title}</h2>
            {subtitle && <div className="mt-0.5 truncate text-[12px] text-slate-500">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("dong")}
            className="-mr-1 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Nhãn field trong form popup. `labelId` → control không phải input (vd CustomSelect) trỏ aria-labelledby tới nhãn. */
export function ModalField({ label, htmlFor, labelId, required, children, hint }: {
  label: string;
  htmlFor?: string;
  labelId?: string;
  required?: boolean;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label id={labelId} htmlFor={htmlFor} className="block text-[12px] font-medium text-slate-600">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {children}
      {hint && <div className="text-[12px] text-slate-500">{hint}</div>}
    </div>
  );
}

export const MODAL_INPUT =
  "h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15";

export const MODAL_TEXTAREA =
  "w-full resize-y rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15";

export const BTN_PRIMARY =
  "inline-flex h-9 items-center justify-center rounded-md bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_SECONDARY =
  "inline-flex h-9 items-center justify-center rounded-md px-3 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100";

export const BTN_DANGER_GHOST =
  "inline-flex h-9 items-center justify-center rounded-md px-3 text-[13px] font-medium text-red-600 transition-colors hover:bg-red-50";
