"use client";

import type { ReactNode } from "react";

interface IconButtonProps {
  /** Tên truy cập + tooltip, vd "Xoá vai trò Kế toán". */
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** Nút icon nhỏ trong tiêu đề cột vai trò (đổi tên / xoá). */
export function IconButton({ label, danger, disabled, onClick, children }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded p-1 text-slate-500 transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40 ${
        danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-slate-200/70 hover:text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}
