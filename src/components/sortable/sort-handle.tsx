"use client";

import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SortableHandleProps } from "./use-sortable-rows";

// OGS-334 — tay nắm kéo + vạch báo chỗ thả của khối kéo đổi thứ tự (use-sortable-rows.ts). Dùng lại được cho bảng / danh sách khác.

/** Tay nắm kéo: nút (focus được, ↑ / ↓ chuyển 1 bậc), giãn hết ô chứa — vùng chạm = cả ô. */
export function SortHandle({ handle, label, hint, className }: { handle: SortableHandleProps; label: string; hint?: string; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ?? label}
      {...handle}
      className={cn(
        "inline-flex h-full w-full cursor-grab touch-none select-none items-center [-webkit-touch-callout:none] justify-center rounded text-slate-400 transition-colors hover:text-slate-700 active:cursor-grabbing",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40",
        className,
      )}
    >
      <GripVertical size={16} aria-hidden />
    </button>
  );
}

/** Vạch báo chỗ sẽ thả (đặt trong khung chứa các dòng — khung có position: relative). */
export function SortIndicator({ top }: { top: number | null }) {
  if (top === null) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 z-30 h-0.5 -translate-y-1/2 rounded-full bg-os-primary" style={{ top }} data-sort-indicator>
      <span className="absolute -left-0.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-os-primary" />
    </div>
  );
}
