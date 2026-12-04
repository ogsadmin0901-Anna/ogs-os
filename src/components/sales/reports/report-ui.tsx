import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Primitive giao diện dùng chung của Dashboard CRM (không state).

/** Màu biểu đồ (trục / lưới / con trỏ) — trung tính, lùi về sau. */
export const CHART_INK = { axis: "#64748b", grid: "#e2e8f0", baseline: "#cbd5e1", cursor: "#f1f5f9" } as const;

/** Ký hiệu chú giải: ô vuông cho cột, gạch ngắn cho đường. */
export function SeriesKeyMark({ color, shape }: { color: string; shape: "bar" | "line" }) {
  return shape === "bar" ? (
    <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: color }} aria-hidden />
  ) : (
    <span className="h-[3px] w-3.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
  );
}

/** Trạng thái rỗng gọn trong card. */
export function ReportEmpty({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="text-[13px] font-medium text-slate-600">{title}</p>
      {hint && <p className="mt-0.5 text-[12px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** Khung card phẳng: tiêu đề 13px + hành động bên phải. */
export function SectionCard({
  title,
  meta,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("min-w-0 rounded-lg border border-slate-200 bg-white", className)}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-100 px-4 py-2.5">
        <h3 className="text-[13px] font-semibold text-slate-800">{title}</h3>
        {meta && <span className="text-[12px] text-slate-500">{meta}</span>}
        {actions && <div className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</div>}
      </header>
      <div className={cn("min-w-0", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Bảng cuộn ngang trong khung (trang không bao giờ tràn ngang trên mobile). */
export function TableScroll({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("w-full overflow-x-auto", className)}>{children}</div>;
}

export const TH = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
export const TH_RIGHT = `${TH} text-right`;
export const TD = "px-3 py-2 text-[13px] text-slate-700 align-middle";
export const TD_RIGHT = `${TD} text-right`;
export const THEAD_ROW = "border-b border-slate-200 bg-slate-50/80";
export const TBODY_ROW = "border-b border-slate-100 last:border-0 transition-colors hover:bg-slate-50/70";

export const BTN_SM_SECONDARY =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
