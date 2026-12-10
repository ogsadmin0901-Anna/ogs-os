"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { CalendarPopover } from "@/components/spaces/calendar/calendar-popover";
import { useTranslations } from "next-intl";

// Mảnh UI dùng chung của tab "Phân bổ thời gian": khung mục, ô số liệu, nút "cách tính" (popup công thức), chuyển Biểu đồ / Bảng.

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-1";

/** Nút ⓘ mở popup "Cách tính" (bấm / Enter — dùng được cả trên điện thoại). */
export function FormulaHint({ title, children }: { title: string; children: ReactNode }) {
  const t = useTranslations("components.calendar.timeInsight.timeInsightUi");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("cachTinh", { title })}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 ${FOCUS}`}
      >
        <Info size={13} aria-hidden />
      </button>
      {open && (
        <CalendarPopover anchorRef={ref} label={t("cachTinh", { title })} onClose={() => setOpen(false)} className="w-[300px] max-w-[calc(100vw-16px)]">
          <div className="space-y-1.5 p-3 text-[12px] leading-relaxed text-slate-600">
            <p className="text-[12px] font-semibold text-slate-800">{title}</p>
            {children}
          </div>
        </CalendarPopover>
      )}
    </>
  );
}

interface SectionProps {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}

/** 1 mục lớn của tab (Phân bổ / Hiệu quả / Trống): tiêu đề + mô tả ngắn + nội dung. */
export function Section({ title, description, action, children, id }: SectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-2.5" id={id}>
      <header className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h2 id={headingId} className="text-[15px] font-semibold tracking-tight text-slate-900">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-[12px] text-slate-500">{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Thẻ trắng viền mảnh (khối con trong 1 mục). */
export function Panel({ title, hint, action, children, className = "", ...rest }: { title?: string; hint?: ReactNode; action?: ReactNode; children: ReactNode; className?: string } & Record<`data-${string}`, string>) {
  return (
    <div className={`min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 ${className}`} {...rest}>
      {(title || action) && (
        <div className="mb-2.5 flex items-center justify-between gap-2">
          {title && (
            <h3 className="flex min-w-0 items-center gap-1 text-[13px] font-semibold text-slate-800">
              <span className="truncate">{title}</span>
              {hint}
            </h3>
          )}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export type ViewMode = "chart" | "table";

/** Chuyển Biểu đồ / Bảng (bảng = số liệu đầy đủ, đọc được không cần màu). */
export function ViewToggle({ value, onChange, label }: { value: ViewMode; onChange: (v: ViewMode) => void; label: string }) {
  const t = useTranslations("components.calendar.timeInsight.timeInsightUi");
  const options: { value: ViewMode; label: string }[] = [
    { value: "chart", label: t("bieuDo") },
    { value: "table", label: t("bang") },
  ];
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`h-6 rounded px-2 text-[12px] font-medium transition-colors ${FOCUS} ${
            value === o.value ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-800"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Ô màu nhỏ đứng trước nhãn (nhận diện loại — luôn kèm chữ). */
export function Swatch({ color, className = "h-2.5 w-2.5" }: { color: string; className?: string }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-[3px] ${className}`} style={{ backgroundColor: color }} />;
}
