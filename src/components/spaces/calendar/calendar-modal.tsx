"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";

// Khung popup của lịch (chi tiết / tạo / sửa khối thời gian): portal ra document.body, z-[60]
// như ConfirmDialog, nền mờ bấm để đóng, Esc để đóng, giữ focus trong popup và trả focus về nút mở.
// Mount khi mở, unmount khi đóng. Đổi nội dung (chi tiết → sửa) KHÔNG unmount khung → focus vẫn đúng.

const noopSubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

interface CalendarModalProps {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Lớp bề rộng tối đa, vd "max-w-lg". */
  width?: string;
  /** Đang kéo 1 việc từ trong popup xuống lưới → popup ẩn + chuột xuyên qua (vẫn mount để kéo không bị huỷ). */
  passThrough?: boolean;
}

export function CalendarModal({ title, subtitle, onClose, children, width = "max-w-lg", passThrough = false }: CalendarModalProps) {
  const t = useTranslations("components.spaces.calendar.calendarModal");
  const titleId = useId();
  const isClient = useIsClient();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: isClient });
  // Nhớ phần tử đang focus (nút mở) ngay lần render đầu — TRƯỚC khi autoFocus kéo focus vào trong.
  const [returnFocusTo] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  // StrictMode chạy cleanup giả rồi chạy lại effect → chỉ trả focus khi popup THẬT SỰ đã đóng.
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
    // Esc đã dùng để đóng dropdown / hộp xác nhận bên trong (preventDefault) → không đóng popup.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!isClient) return null;

  return createPortal(
    <div className={`fixed inset-0 z-[60] flex items-center justify-center p-4 ${passThrough ? "pointer-events-none opacity-0" : ""}`}>
      <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex max-h-[90vh] w-full ${width} flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl`}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="break-words text-[15px] font-semibold leading-snug text-slate-900">
              {title}
            </h2>
            {subtitle && <div className="mt-0.5 text-[12px] text-slate-500">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("dong")}
            className="-mr-1 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ModalBody({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>;
}

export function ModalFooter({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3">{children}</div>;
}

/** Nhãn + control + lỗi của 1 field trong form popup. */
export function ModalField({
  label,
  htmlFor,
  labelId,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  labelId?: string;
  error?: string | null;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label id={labelId} htmlFor={htmlFor} className="block text-[12px] font-medium text-slate-500">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[12px] font-medium text-red-600">
          {error}
        </p>
      ) : hint ? (
        <div className="text-[12px] text-slate-500">{hint}</div>
      ) : null}
    </div>
  );
}

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1";

/** Cao h-10 + bo rounded-lg như CustomSelect → các ô trong form thẳng hàng. */
export const INPUT_CLASS =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-red-400";

export const TEXTAREA_CLASS =
  "w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15";

export const BTN_PRIMARY = `inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

export const BTN_SECONDARY = `inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 active:bg-slate-200 ${FOCUS_RING}`;

export const BTN_OUTLINE = `inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 ${FOCUS_RING}`;

export const BTN_DANGER_GHOST = `inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-red-600 transition-colors hover:bg-red-50 active:bg-red-100 ${FOCUS_RING}`;
