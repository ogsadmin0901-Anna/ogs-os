"use client";

import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { sourceLabel } from "@/lib/corp-memory/model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Mảnh giao diện dùng chung của tab Bộ nhớ (Users → Agent AI → Bộ nhớ): nút, ô nhập, nhãn nguồn, ngày, khung hộp thoại (createPortal).

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";
export const FIELD =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20";
export const TEXTAREA =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[12.5px] leading-relaxed text-slate-800 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20";
export const PRIMARY_BUTTON = cn(
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);
export const SECONDARY_BUTTON = cn(
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);
export const GHOST_BUTTON = cn(
  "inline-flex h-8 items-center justify-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);
export const DANGER_GHOST_BUTTON = cn(
  "inline-flex h-8 items-center justify-center gap-1 rounded-md px-2 text-[12px] font-medium text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);

const SOURCE_TONE: Readonly<Record<string, string>> = {
  meeting: "bg-violet-50 text-violet-700 ring-violet-200",
  checkin: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  learning: "bg-amber-50 text-amber-800 ring-amber-200",
  plan: "bg-sky-50 text-sky-700 ring-sky-200",
  agent: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  upload: "bg-slate-50 text-slate-600 ring-slate-200",
};

/** Nhãn nguồn: file viết tay không gắn nhãn (mặc định). */
export function SourceBadge({ source }: { source: string }) {
  if (source === "manual") return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset", SOURCE_TONE[source] ?? SOURCE_TONE.upload)}>
      {sourceLabel(source)}
    </span>
  );
}

const DATE_TIME = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : DATE_TIME.format(d);
}

export function FolderIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

export function FileIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

interface DialogProps {
  title: string;
  onClose: () => void;
  busy?: boolean;
  /** Rộng: "md" (hộp nhỏ) | "xl" (soạn file / lịch sử). */
  size?: "md" | "xl";
  footer?: ReactNode;
  children: ReactNode;
}

/** Khung hộp thoại: portal ra body, nền mờ bấm để đóng, Esc đóng, giữ focus bên trong. */
export function MemoryDialog({ title, onClose, busy = false, size = "md", footer, children }: DialogProps) {
  const t = useTranslations("components.corpMemory.memoryUi");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/30" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "relative flex max-h-[92dvh] w-full flex-col rounded-t-xl border border-slate-200 bg-white shadow-2xl sm:rounded-xl",
          size === "xl" ? "sm:max-w-4xl" : "sm:max-w-lg",
        )}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900">
            {title}
          </h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("dong")} className={cn("rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800", FOCUS)}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
