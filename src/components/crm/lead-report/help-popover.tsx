"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Dấu "?" giải thích cách tính một ô số — dùng chung cho dashboard Khai thác KH và báo cáo bán hàng.

export interface TileHelp {
  /** Câu hỏi ô số trả lời. */
  what: string;
  /** Công thức (1 dòng). */
  formula: string;
  /** Giải thích thêm từng ý. */
  notes?: string[];
  /** Số thật của kỳ đang xem (cho người đọc tự cộng lại). */
  example?: string;
}

/** Dấu "?" — rê chuột / bấm / focus để mở ô giải thích cách tính (Esc hoặc bấm ra ngoài để đóng). */
export function HelpPopover({ label, help, align = "left" }: { label: string; help: TileHelp; align?: "left" | "right" }) {
  const t = useTranslations("components.crm.leadReport.helpPopover");
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setPinned(false); setOpen(false); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setPinned(false); setOpen(false); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [pinned]);
  return (
    <span ref={ref} className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => !pinned && setOpen(false)}>
      <button
        type="button"
        aria-label={t("cachTinh", { label })}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => { setPinned((p) => !p); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => !pinned && setOpen(false)}
        className={cn(
          "relative inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)]/40 max-md:before:absolute max-md:before:-inset-3 max-md:before:content-['']",
          open ? "border-[var(--os-primary)] bg-[var(--os-soft)] text-[var(--os-primary)]" : "border-slate-300 text-slate-500 hover:border-slate-400 hover:text-slate-700",
        )}
      >
        ?
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cn(
            "absolute top-6 z-40 w-[300px] max-w-[80vw] rounded-lg border border-slate-200 bg-white p-3 text-left text-[12px] font-normal leading-relaxed text-slate-600 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.3)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <span className="block text-[12px] font-semibold text-slate-900">{label}</span>
          <span className="mt-0.5 block text-slate-500">{help.what}</span>
          <span className="mt-2 block rounded-md bg-slate-50 px-2 py-1.5 font-medium text-slate-800">{help.formula}</span>
          {help.notes && help.notes.length > 0 && (
            <span className="mt-2 block space-y-1">
              {help.notes.map((n) => (
                <span key={n} className="flex gap-1.5"><span aria-hidden className="text-slate-400">•</span><span>{n}</span></span>
              ))}
            </span>
          )}
          {help.example && <span className="mt-2 block border-t border-slate-100 pt-2 text-slate-700">{help.example}</span>}
        </span>
      )}
    </span>
  );
}
