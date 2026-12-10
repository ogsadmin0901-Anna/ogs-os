"use client";

import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { OS_INPUT_CLASS } from "@/components/os/os-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { formatVnd } from "@/lib/finance/finance-format";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Mảnh giao diện dùng chung của tab KOL / UGC và Video Booking (OGS-82): ô form có lỗi THEO Ô, ngăn kéo chi tiết (portal ra
// document.body, mobile rộng hết màn), hàng thẻ số. Chữ qua useCommerceT (VI | EN).

export function FieldShell({
  label,
  error,
  required,
  htmlFor,
  wide,
  hint,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  htmlFor?: string;
  wide?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <label htmlFor={htmlFor} className="mb-1 block text-[11px] font-medium text-slate-500">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1 text-[10px] text-slate-400">{hint}</p>
      )}
    </div>
  );
}

const inputClass = (error?: string) => cn(OS_INPUT_CLASS, error && "border-red-400 bg-red-50/40 focus:border-red-500 focus:ring-red-200");

type Common = { label: string; error?: string; required?: boolean; wide?: boolean; hint?: string; disabled?: boolean };

export function TextInput({ value, onChange, type = "text", placeholder, ...rest }: Common & { value: string; onChange: (v: string) => void; type?: "text" | "url" | "date"; placeholder?: string }) {
  const id = useId();
  return (
    <FieldShell {...rest} htmlFor={id}>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        disabled={rest.disabled}
        aria-invalid={!!rest.error || undefined}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass(rest.error)}
      />
    </FieldShell>
  );
}

export function TextArea({ value, onChange, ...rest }: Common & { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <FieldShell {...rest} htmlFor={id}>
      <textarea
        id={id}
        rows={3}
        value={value}
        disabled={rest.disabled}
        aria-invalid={!!rest.error || undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cn(inputClass(rest.error), "h-auto min-h-16 py-1.5")}
      />
    </FieldShell>
  );
}

/** Ô số nguyên: giữ chữ người gõ; gửi lên số (gõ sai → server báo "Phải là số" đúng ô). */
export function IntInput({ value, onChange, ...rest }: Common & { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <FieldShell {...rest} htmlFor={id}>
      <input
        id={id}
        inputMode="numeric"
        value={value}
        disabled={rest.disabled}
        aria-invalid={!!rest.error || undefined}
        onChange={(e) => onChange(e.target.value.replace(/[^\d-]/g, "").slice(0, 9))}
        className={cn(inputClass(rest.error), "text-right tabular-nums")}
      />
    </FieldShell>
  );
}

/** Ô tiền VND: chấm phân cách nghìn, rỗng → null. */
export function MoneyInput({ value, onChange, ...rest }: Common & { value: number | null; onChange: (v: number | null) => void }) {
  const tr = useTranslations("components.commerce.bookingUi");
  const { locale } = useCommerceT();
  const id = useId();
  return (
    <FieldShell {...rest} htmlFor={id}>
      <div className="relative">
        <input
          id={id}
          inputMode="numeric"
          value={value === null ? "" : formatVnd(value, locale)}
          disabled={rest.disabled}
          aria-invalid={!!rest.error || undefined}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 15);
            onChange(digits ? Number(digits) : null);
          }}
          className={cn(inputClass(rest.error), "pr-7 text-right tabular-nums")}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">{tr("d")}</span>
      </div>
    </FieldShell>
  );
}

export function SelectInput({ value, onChange, options, allowEmpty, ...rest }: Common & { value: string; onChange: (v: string) => void; options: readonly CustomSelectOption[]; allowEmpty?: boolean }) {
  const { t } = useCommerceT();
  const id = useId();
  const opts = allowEmpty ? [{ value: "", label: t("form.none") }, ...options] : [...options];
  return (
    <FieldShell {...rest} htmlFor={id}>
      <CustomSelect id={id} size="sm" value={value} onChange={onChange} options={opts} disabled={rest.disabled} placeholder={t("form.choose")} emptyText={t("form.noOptions")} />
    </FieldShell>
  );
}

/** "12" → 12; trống → null; khác → giữ chữ (server báo lỗi đúng ô). */
export function intFromText(v: string): number | string | null {
  const s = v.trim();
  if (!s) return null;
  return /^-?\d+$/.test(s) ? Number(s) : s;
}

/** "10.5" / "10,5" → 10.5; trống → null; khác → giữ chữ. */
export function decimalFromText(v: string): number | string | null {
  const s = v.trim().replace(",", ".");
  if (!s) return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : v;
}

/** Ngăn kéo chi tiết bên phải (mobile rộng hết màn). Esc / bấm nền để đóng (trừ khi đang lưu hoặc đang mở hộp con). */
export function BookingDrawer({
  title,
  eyebrow,
  chips,
  onClose,
  busy,
  paused,
  footer,
  children,
  dataAttr,
}: {
  title: string;
  eyebrow: string;
  chips?: ReactNode;
  onClose: () => void;
  busy?: boolean;
  /** Đang mở hộp thoại con → không bắt phím / focus. */
  paused?: boolean;
  footer?: ReactNode;
  children: ReactNode;
  dataAttr?: Record<string, string>;
}) {
  const { t } = useCommerceT();
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: !paused });
  useEffect(() => {
    if (paused) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [paused, busy, onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={busy ? undefined : onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} {...dataAttr} className="relative flex h-full w-full max-w-[720px] flex-col bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{eyebrow}</p>
            <h2 id={titleId} className="break-words text-[16px] font-bold text-[#1A2B20]">
              {title}
            </h2>
            {chips && <div className="mt-1 flex flex-wrap gap-1">{chips}</div>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("detail.close")} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="size-4" />
          </button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="space-y-2 border-t border-slate-100 px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function DrawerSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Hàng thẻ số trên cùng của tab — mobile 2 cột, máy tính chia đều. */
export function StatRow({ items }: { items: readonly { key: string; label: string; value: ReactNode; hint?: ReactNode; danger?: boolean }[] }) {
  return (
    <div
      className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:[grid-template-columns:repeat(var(--stat-cols),minmax(0,1fr))]"
      style={{ ["--stat-cols" as string]: String(items.length) }}
    >
      {items.map((it) => (
        <div key={it.key} data-commerce-stat={it.key} className="min-w-0 rounded-lg bg-[#E8F0EA] p-3">
          <p className="truncate text-[11px] font-medium text-slate-600" title={it.label}>
            {it.label}
          </p>
          <p className={cn("mt-1 text-[22px] font-bold leading-tight tabular-nums", it.danger ? "text-red-600" : "text-[#1A2B20]")}>{it.value}</p>
          {it.hint && <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{it.hint}</p>}
        </div>
      ))}
    </div>
  );
}

/** "2026-12-10T03:00:00Z" → "10/12/2026 10:00" (giờ VN). */
export function formatDateTimeVn(iso: string | null | undefined, locale: "vi" | "en"): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
