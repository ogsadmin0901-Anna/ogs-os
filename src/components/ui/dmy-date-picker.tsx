"use client";

import { useRef } from "react";
import { Calendar, X } from "lucide-react";
import { fmtDateVN } from "@/lib/date-range";
import { cn } from "@/lib/utils";

// Ô ngày luôn hiện dd/mm/yyyy (OGS-243 — ô <input type="date"> gốc hiện theo locale máy, vd mm/dd/yyyy). Nút (icon lịch + ngày) mở bộ chọn
// ngày gốc của trình duyệt qua showPicker; <input type="date"> nằm ẩn dưới nút chỉ để dùng bộ chọn. Giá trị vào / ra: "YYYY-MM-DD" ("" =
// chưa chọn). Có nút X bỏ ngày khi đã chọn. Khác ô GÕ ngày DmyDateInput (components/my-work-item/dmy-date-input.tsx — gõ tay, lưu khi rời ô):
// đây là nút + bộ chọn gốc, báo ngày qua onChange (dùng ở form, vd hộp Tạo việc).
// OGS-300: Safari iPhone bỏ qua showPicker / click() gọi từ code → bấm nút không ra bộ chọn. Máy cảm ứng (pointer-coarse): ô ngày gốc
// (trong suốt) nằm ĐÈ lên nút và nhận chạm thẳng → trình duyệt tự mở bộ chọn của máy. Máy tính giữ như cũ (ô gốc không nhận chuột, nút
// mở bằng showPicker).

/**
 * Lớp cho ô <input type="date"> trong suốt nằm trên nút ngày (OGS-300): máy tính không nhận chuột; máy cảm ứng nhận chạm (đè lên nút,
 * dưới nút X — nút X đặt z-20). Chữ 16px để iPhone không tự phóng to khi chạm. Dùng chung cho các ô "nút + bộ chọn gốc".
 */
export const NATIVE_DATE_OVERLAY_CLASS =
  "pointer-events-none absolute inset-0 z-10 block h-full w-full appearance-none text-base opacity-0 pointer-coarse:enabled:pointer-events-auto pointer-coarse:enabled:cursor-pointer";

export interface DmyDatePickerProps {
  /** id của nút (để <label htmlFor> trỏ tới). */
  id?: string;
  /** "YYYY-MM-DD" — "" = chưa chọn. */
  value: string;
  onChange: (ymd: string) => void;
  disabled?: boolean;
  /** Chữ khi chưa chọn ngày (qua i18n, vd "dd/mm/yyyy"). */
  placeholder: string;
  /** Nhãn đọc màn hình của nút X. */
  clearLabel: string;
  className?: string;
}

export function DmyDatePicker({ id, value, onChange, disabled = false, placeholder, clearLabel, className }: DmyDatePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const display = fmtDateVN(value);

  function openPicker() {
    const input = inputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      // Trình duyệt chưa có showPicker → để input tự mở bộ chọn khi được bấm.
      input.focus();
      input.click();
    }
  }

  return (
    // Ô gốc đang được chạm / có focus (máy cảm ứng) → nút hiện viền focus như khi bấm nút.
    <div className={cn("relative isolate [&:has(>input:focus)>button]:border-blue-400 [&:has(>input:focus)>button]:ring-2 [&:has(>input:focus)>button]:ring-blue-100", className)} data-dmy-date-picker>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        onClick={openPicker}
        disabled={disabled}
        className={cn(
          "flex h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm text-slate-800 transition-colors",
          "hover:border-slate-300 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100",
          "disabled:cursor-not-allowed disabled:opacity-60",
          value && !disabled && "pr-9",
        )}
      >
        <Calendar size={14} className="shrink-0 text-slate-500" aria-hidden />
        <span className={display ? "tabular-nums" : "text-slate-400"}>{display ?? placeholder}</span>
      </button>
      <input
        ref={inputRef}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={NATIVE_DATE_OVERLAY_CLASS}
      />
      {value && !disabled && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            buttonRef.current?.focus(); // nút X biến mất → giữ focus ở ô ngày
          }}
          aria-label={clearLabel}
          title={clearLabel}
          className="absolute right-1 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
