"use client";

import type { InputHTMLAttributes, ReactNode } from "react";

// Ô nhập dùng chung của trang khách hàng: kiểu ô nhập / ô chọn, ô tiền (hiện "1.250.000", lưu số nguyên đồng), nhãn field.

const VND = new Intl.NumberFormat("vi-VN");

export const FIELD_INPUT =
  "h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

/** Bọc CustomSelect (trigger h-10 mặc định) cho cùng cỡ với ô nhập h-9 của form. */
export const SELECT_WRAP = "min-w-0 [&_button]:h-9 [&_button]:rounded-md [&_button]:bg-white [&_button]:text-[13px]";

type BaseProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">;

export function MoneyInput({ value, onChange, className = FIELD_INPUT, ...rest }: BaseProps & { value: number; onChange: (value: number) => void }) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={value ? VND.format(value) : ""}
      placeholder={rest.placeholder ?? "0"}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 14);
        onChange(digits ? Number(digits) : 0);
      }}
      className={`${className} text-right tabular-nums`}
    />
  );
}

/** Nhãn + ô của form (khung soạn hoạt động, tạo deal). */
export function Field({
  label,
  htmlFor,
  required,
  hint,
  className = "",
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`min-w-0 space-y-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-slate-500">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {children}
      {hint && <p className="text-[12px] text-slate-500">{hint}</p>}
    </div>
  );
}
