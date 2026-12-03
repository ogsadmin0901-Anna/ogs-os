"use client";

import type { KrNumberDraft } from "@/lib/kr-metric";
import { cn } from "@/lib/utils";

// Ô nhập Target / Current của KR: <input type="text">, rỗng = chưa có số. Đọc theo vi-VN ở parseKrNumberInput
// ("1.500" = 1500, "1.500,25" = 1500,25) — type="number" hiểu "1.500" là 1,5 (sai 1000 lần) và hay kẹt validity.
// Không đặt inputMode decimal/numeric: bàn phím số của iPhone không có dấu '-' (KR âm, VD lỗ -200).

export interface KrNumberInputProps {
  id?: string;
  value: KrNumberDraft;
  onChange: (value: KrNumberDraft) => void;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export function KrNumberInput({
  id,
  value,
  onChange,
  invalid = false,
  describedBy,
  disabled = false,
  placeholder,
  ariaLabel,
  className,
}: KrNumberInputProps) {
  return (
    <input
      id={id}
      type="text"
      autoComplete="off"
      spellCheck={false}
      value={value.raw}
      onChange={(e) => onChange({ raw: e.target.value, bad: false })}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      className={cn(
        "tabular-nums",
        invalid && "border-red-400 focus:border-red-500 focus:ring-red-500/15",
        className,
      )}
    />
  );
}
