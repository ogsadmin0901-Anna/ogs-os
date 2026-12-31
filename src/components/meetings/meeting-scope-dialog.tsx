"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY } from "@/components/spaces/calendar/calendar-modal";
import { cn } from "@/lib/utils";
import type { MeetingScope } from "@/lib/meetings/meeting-series-model";

// OGS-413 — hỏi phạm vi khi sửa / hủy 1 buổi thuộc chuỗi họp lặp: "Chỉ buổi này" / "Cả chuỗi" / "Thôi". Cả chuỗi = buổi này + các buổi chưa
// bắt đầu (buổi đã qua giữ nguyên). Đang xử lý → nút đã chọn hiện "Đang xử lý…", mọi nút khoá, không đóng được. Esc / bấm nền = Thôi.

export function MeetingScopeDialog({
  open,
  title,
  description,
  danger = false,
  busyScope = null,
  onPick,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  /** Hủy → nút đỏ. */
  danger?: boolean;
  /** Phạm vi đang xử lý (null = không). */
  busyScope?: MeetingScope | null;
  onPick: (scope: MeetingScope) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("components.meetings.scope");
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open, initialFocusRef: cancelRef });
  const busy = busyScope !== null;

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open, busy, onCancel]);

  if (!open || typeof document === "undefined") return null;

  const pickClass = danger ? cn(BTN_PRIMARY, "bg-red-600 hover:bg-red-700 active:bg-red-800") : BTN_PRIMARY;
  const label = (scope: MeetingScope) => (busyScope === scope ? t("dangXuLy") : scope === "one" ? t("chiBuoiNay") : t("caChuoi"));
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center" data-meeting-scope-dialog>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative w-[min(92vw,400px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
          {title}
        </h3>
        <p id={descId} className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-slate-500">
          {description}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button ref={cancelRef} type="button" className={BTN_SECONDARY} onClick={onCancel} disabled={busy} data-scope-cancel>
            {t("thoi")}
          </button>
          <button type="button" className={BTN_OUTLINE} onClick={() => onPick("one")} disabled={busy} aria-busy={busyScope === "one" || undefined} data-scope-one>
            {busyScope === "one" && <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {label("one")}
          </button>
          <button type="button" className={pickClass} onClick={() => onPick("series")} disabled={busy} aria-busy={busyScope === "series" || undefined} data-scope-series>
            {busyScope === "series" && <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {label("series")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
