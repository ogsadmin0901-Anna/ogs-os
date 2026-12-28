import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Thanh ngang + màu theo mockup Tab 4 (Anna 28/12) — dùng chung cho phần máy chủ (Pipeline) và phần chạy trên máy (Doanh thu theo khách /
// PIC / Tier). File thường (không "use client") để server component đọc được hằng màu.

/** Màu của mockup (file CSS chung): xanh chính, xanh nhạt, xanh xám, xám (Khác / chưa gắn). */
export const MOCK_COLORS = { main: "#3b795e", light: "#9eb686", sage: "#6b9172", gray: "#b9c3bc" } as const;

/** 1 dòng thanh ngang của mockup: tên trái, số đậm phải, rãnh + thanh màu bên dưới. */
export function BarRow({ label, value, ratio, color, muted, ariaLabel, attrs }: { label: string; value: ReactNode; ratio: number; color: string; muted?: boolean; ariaLabel?: string; attrs?: Record<string, string> }) {
  return (
    <li className="space-y-1.5" aria-label={ariaLabel} {...attrs}>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className={cn("min-w-0 truncate", muted ? "text-os-muted" : "text-os-ink")}>{label}</span>
        <b className="shrink-0 text-right font-semibold tabular-nums text-os-ink">{value}</b>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#e9efe9]" aria-hidden>
        <i className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, background: color }} />
      </div>
    </li>
  );
}
