"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
  /** Đang xử lý (vd đang xoá): khoá 2 nút + Esc/backdrop, nút xác nhận hiện busyLabel. */
  busy?: boolean;
  busyLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Nội dung thêm giữa lời mô tả và 2 nút (vd công tắc tuỳ chọn). */
  children?: ReactNode;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel: confirmLabelProp,
  cancelLabel: cancelLabelProp,
  variant = "default",
  busy = false,
  busyLabel,
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  const t = useTranslations("components.ui.confirmDialog");
  const confirmLabel = confirmLabelProp ?? t("xacNhan");
  const cancelLabel = cancelLabelProp ?? t("huy");
  const titleId = useId();
  const descriptionId = useId();
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  // Thao tác nguy hiểm (xoá…) → focus nút "Huỷ" (WAI-ARIA alertdialog: hành động ít phá huỷ nhất),
  // để Enter lặp / bấm Enter 2 lần không xoá nhầm. Hộp thường → focus nút xác nhận như cũ.
  const panelRef = useFocusTrap<HTMLDivElement>({
    active: open,
    initialFocusRef: variant === "danger" ? cancelButtonRef : confirmButtonRef,
  });

  useEffect(() => {
    if (!open) return;
    // Enter do NÚT đang focus tự xử lý — KHÔNG bắt Enter toàn trang:
    // trước đây đang focus "Huỷ" mà nhấn Enter vẫn xoá.
    // Capture trên window → chạy TRƯỚC listener Esc của popup/side-panel bên dưới (đăng ký trên document);
    // preventDefault để chúng biết Esc này đã dùng để đóng hộp xác nhận.
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open, onCancel, busy]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={busy ? undefined : onCancel}
      />
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className="relative w-[min(92vw,380px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">{title}</h3>
        {description && (
          <p id={descriptionId} className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-slate-500">{description}</p>
        )}
        {children}
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button ref={cancelButtonRef} variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
          <Button
            ref={confirmButtonRef}
            size="sm"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
            className={variant === "danger" ? "bg-red-600 text-white hover:bg-red-700" : ""}
          >
            {busy && busyLabel ? busyLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
