"use client";

import { useRef } from "react";
import { Calendar, X } from "lucide-react";
import { fmtDateVN } from "@/lib/date-range";
import { NATIVE_DATE_OVERLAY_CLASS } from "@/components/ui/dmy-date-picker";
import { cn } from "@/lib/utils";

// Ô "Ngày mục tiêu" kiểu Atlassian: nút (icon lịch + ngày dd/mm/yyyy) mở bộ chọn ngày gốc của trình duyệt.
// <input type="date"> nằm ẩn dưới nút chỉ để dùng picker native → hiển thị luôn dd/mm/yyyy (không theo locale máy).
// OGS-300: máy cảm ứng — ô gốc trong suốt đè lên nút, nhận chạm thẳng (Safari iPhone bỏ qua showPicker gọi từ code).

export interface GoalUpdateDateFieldProps {
  /** "YYYY-MM-DD" — "" = chưa đặt. */
  value: string;
  onChange: (ymd: string) => void;
  /** Ngày nhỏ nhất chọn được ("YYYY-MM-DD"), thường là ngày bắt đầu. */
  min?: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
}

export function GoalUpdateDateField({ value, onChange, min, invalid = false, describedBy, disabled = false }: GoalUpdateDateFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const display = fmtDateVN(value);

  function openPicker() {
    const input = inputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      // Trình duyệt chưa có showPicker → để input tự mở picker khi được click.
      input.focus();
      input.click();
    }
  }

  return (
    <div className="flex items-center gap-1">
      <div className="relative isolate [&:has(>input:focus)>button]:ring-2 [&:has(>input:focus)>button]:ring-blue-500">
        <button
          ref={buttonRef}
          type="button"
          onClick={openPicker}
          disabled={disabled}
          aria-label={`Ngày mục tiêu: ${display ?? "chưa đặt"}. Bấm để chọn ngày`}
          aria-describedby={describedBy}
          className={cn(
            "inline-flex h-8 items-center gap-2 rounded-md border bg-white px-2.5 text-[13px] text-slate-700 transition-colors",
            "hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
            "disabled:cursor-not-allowed disabled:opacity-50",
            invalid ? "border-red-400" : "border-slate-200",
          )}
        >
          <Calendar size={14} className="shrink-0 text-slate-500" aria-hidden />
          <span className={display ? "tabular-nums" : "text-slate-500"}>{display ?? "Chưa đặt"}</span>
        </button>
        <input
          ref={inputRef}
          type="date"
          tabIndex={-1}
          aria-hidden
          value={value}
          min={min || undefined}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className={NATIVE_DATE_OVERLAY_CLASS}
        />
      </div>
      {value && !disabled ? (
        <button
          type="button"
          onClick={() => {
            onChange("");
            buttonRef.current?.focus(); // nút X biến mất → giữ focus ở ô ngày
          }}
          aria-label="Bỏ ngày mục tiêu"
          title="Bỏ ngày mục tiêu"
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X size={14} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
