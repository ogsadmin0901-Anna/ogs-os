"use client";

import { useEffect, useRef, useState } from "react";
import { Settings2 } from "lucide-react";
import { RECENT_COMPLETED_DAYS } from "@/lib/sprint-visibility";
import { cn } from "@/lib/utils";

// Nút "Tùy chọn" góc trên trang Sprints (owner 2026-11-05: "nút setup bên góc để show lại các sprint đã xong"): bật / tắt hiện
// cả sprint đã xong cũ. Mặc định chỉ hiện sprint đã xong trong RECENT_COMPLETED_DAYS ngày gần đây.

export function SprintListSettings({ showAll, hiddenCount, onShowAllChange }: { showAll: boolean; hiddenCount: number; onShowAllChange: (value: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        data-sprint-settings
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50",
          open ? "border-slate-300 bg-slate-50 text-slate-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
        )}
      >
        <Settings2 size={15} aria-hidden />
        Tùy chọn
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Tùy chọn danh sách sprint"
          className="absolute right-0 top-11 z-50 w-72 max-w-[calc(100vw-32px)] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-slate-800">Hiện cả sprint đã xong</span>
            <button
              type="button"
              role="switch"
              data-sprint-show-all
              aria-checked={showAll}
              aria-label="Hiện cả sprint đã xong"
              onClick={() => onShowAllChange(!showAll)}
              className={cn(
                "relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50",
                showAll ? "bg-blue-500" : "bg-slate-300",
              )}
            >
              <span className={cn("absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", showAll ? "translate-x-4" : "translate-x-0.5")} />
            </button>
          </div>
          <p className="mt-1.5 text-[12px] leading-snug text-slate-500">
            {showAll
              ? "Đang hiện mọi sprint đã xong."
              : `Đang hiện sprint đang chạy, sắp tới và sprint đã xong trong ${RECENT_COMPLETED_DAYS} ngày gần đây${hiddenCount > 0 ? ` — ẩn ${hiddenCount} sprint cũ hơn` : ""}.`}
          </p>
        </div>
      )}
    </div>
  );
}
