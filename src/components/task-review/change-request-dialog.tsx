"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { REVIEW_REASON_MAX } from "@/lib/task-review-model";

// Hộp "Yêu cầu sửa" của Người duyệt (OGS-153): lý do bắt buộc — trống thì nút Gửi khoá (máy chủ vẫn kiểm). Lỗi hiện trong hộp.

export function ChangeRequestDialog({ open, busy, error, onConfirm, onCancel }: {
  open: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<DialogBody busy={busy} error={error} onConfirm={onConfirm} onCancel={onCancel} />, document.body);
}

function DialogBody({ busy, error, onConfirm, onCancel }: { busy: boolean; error: string | null; onConfirm: (reason: string) => void; onCancel: () => void }) {
  const t = useTranslations("components.taskReview.changeRequestDialog");
  const [reason, setReason] = useState("");
  const titleId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: inputRef });
  const trimmed = reason.trim();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onCancel, busy]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative w-full rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:w-[min(92vw,440px)] sm:rounded-xl">
        <h3 id={titleId} className="text-[16px] font-semibold text-slate-900">{t("yeuCauSua")}</h3>
        <label htmlFor={inputId} className="mt-3 block text-[12px] font-medium text-slate-600">
          {t("lyDo")} <span className="text-red-500">*</span>
        </label>
        <textarea id={inputId} ref={inputRef} value={reason} maxLength={REVIEW_REASON_MAX} rows={4} disabled={busy}
          onChange={(e) => setReason(e.target.value)} placeholder={t("lyDoGoiY")}
          className="mt-1 w-full resize-y rounded-md border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-1 focus:ring-blue-400 sm:text-[13px]" />
        {!trimmed && <p className="mt-1 text-[11px] text-slate-500">{t("batBuocLyDo")}</p>}
        {error && <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy} className="h-11 sm:h-9">{t("huy")}</Button>
          <Button disabled={busy || !trimmed} onClick={() => onConfirm(trimmed)} aria-busy={busy}
            className="h-11 bg-amber-600 hover:bg-amber-700 sm:h-9">{busy ? t("dangGui") : t("guiYeuCau")}</Button>
        </div>
      </div>
    </div>
  );
}
