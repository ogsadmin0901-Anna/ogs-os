"use client";

import { useId, type ReactNode } from "react";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { BRAND_CHANNELS } from "@/lib/crm/clients-api-model";
import { cn } from "@/lib/utils";

// Ô form dùng chung của màn Tạo khách hàng (W24) / Tạo Nhãn hàng (W19) — OGS-247.

export const FORM_INPUT =
  "h-10 w-full rounded-lg border border-os-line bg-os-surface px-3 text-[14px] text-os-ink placeholder:text-os-muted focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20 disabled:cursor-not-allowed disabled:bg-os-page disabled:text-os-muted md:h-9 md:text-[13px]";

/** 1 ô: nhãn nhỏ phía trên, nội dung, dòng lỗi đỏ (có `error`) hoặc gợi ý xám. `children` nhận id để gắn nhãn. */
export function Field({
  label,
  required,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string | null;
  hint?: ReactNode;
  className?: string;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-os-muted">
        {label}
        {required && <span className="text-os-danger"> *</span>}
      </label>
      {children(id, error || hint ? msgId : undefined)}
      {error ? (
        <p id={msgId} role="alert" className="mt-1 text-[12px] text-os-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="mt-1 text-[12px] text-os-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Ô chỉ đọc (Mã CUS OS tự cấp, Trạng thái, Khách hàng cha đã chọn). */
export function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 block text-[12px] font-medium text-os-muted">{label}</p>
      <p className="flex h-10 items-center rounded-lg border border-os-line bg-os-page px-3 text-[14px] text-os-ink md:h-9 md:text-[13px]">{value}</p>
    </div>
  );
}

/** Kênh (chọn nhiều) dạng chip tick: Shopee, TikTok Shop, Lazada, Facebook, Website, Zalo, Others. */
export function ChannelChips({ value, onChange, label }: { value: readonly string[]; onChange: (next: string[]) => void; label: string }) {
  const tChannel = useTranslations("common.brandChannel");
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[12px] font-medium text-os-muted">{label}</p>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {BRAND_CHANNELS.map((c) => {
          const on = value.includes(c);
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((v) => v !== c) : [...value, c])}
              className={cn(
                "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors",
                on ? "border-os-accent bg-os-accent-soft text-os-accent-ink" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
              )}
            >
              {on && <Check size={13} aria-hidden />}
              {tChannel(c)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
