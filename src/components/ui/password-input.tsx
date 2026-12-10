"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

type PasswordInputProps = Omit<React.ComponentProps<"input">, "type">;

/**
 * Ô mật khẩu có nút con mắt hiện / ẩn để gõ cho đúng. Nút là type="button" (không gửi form) và giữ focus ở ô nhập.
 * Ẩn nút "reveal" riêng của Edge để không hiện 2 con mắt.
 */
export function PasswordInput({ className, disabled, ...props }: PasswordInputProps) {
  const t = useTranslations("components.ui.passwordInput");
  const [visible, setVisible] = React.useState(false);
  const Icon = visible ? EyeOff : Eye;
  const label = visible ? t("anMatKhau") : t("hienMatKhau");
  return (
    <div className="relative">
      <Input
        {...props}
        disabled={disabled}
        type={visible ? "text" : "password"}
        className={cn("pr-10 [&::-ms-reveal]:hidden", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        onMouseDown={(e) => e.preventDefault()}
        disabled={disabled}
        aria-label={label}
        aria-pressed={visible}
        title={label}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-400 transition-colors hover:text-slate-700 focus-visible:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40 disabled:pointer-events-none disabled:opacity-50"
      >
        <Icon className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
