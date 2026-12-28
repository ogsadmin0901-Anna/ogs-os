"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { BLOCKED_REASON_MAX } from "@/lib/work-item-status-model";
import { useTranslations } from "next-intl";

/**
 * Chọn "Bị chặn" (OGS-35) → hỏi lý do (bắt buộc) trước khi lưu. Lý do trống → nút Lưu khoá; máy chủ vẫn kiểm.
 * Dùng chung: panel chi tiết, Backlog, Board, Calendar, Tạo nhanh. `title` / `reasonLabel` đổi chữ riêng cho từng màn (Công việc V3 ghi
 * «Đang chờ» — OGS-364); bỏ trống = chữ mặc định.
 */
export function BlockedReasonDialog({ open, initialReason = "", busy = false, title, reasonLabel, onConfirm, onCancel }: {
  open: boolean;
  initialReason?: string;
  busy?: boolean;
  title?: string;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<DialogBody initialReason={initialReason} busy={busy} title={title} reasonLabel={reasonLabel} onConfirm={onConfirm} onCancel={onCancel} />, document.body);
}

function DialogBody({ initialReason, busy, title, reasonLabel, onConfirm, onCancel }: {
  initialReason: string;
  busy: boolean;
  title?: string;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("components.spaces.taskFields.blockedReasonDialog");
  const [reason, setReason] = useState(initialReason);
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative w-[min(92vw,420px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">{title ?? t("chuyenSangBiChan")}</h3>
        <label htmlFor={inputId} className="mt-3 block text-[12px] font-medium text-slate-600">
          {reasonLabel ?? t("lyDoBiChan")} <span className="text-red-500">*</span>
        </label>
        <textarea id={inputId} ref={inputRef} value={reason} maxLength={BLOCKED_REASON_MAX} rows={3}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("vdChoKhachGuiFile")}
          className="mt-1 w-full resize-y rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
        {!trimmed && <p className="mt-1 text-[11px] text-slate-500">{t("batBuocNhapLyDo")}</p>}
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{t("huy")}</Button>
          <Button size="sm" disabled={busy || !trimmed} onClick={() => onConfirm(trimmed)}>{busy ? t("dangLuu") : t("luu")}</Button>
        </div>
      </div>
    </div>
  );
}
