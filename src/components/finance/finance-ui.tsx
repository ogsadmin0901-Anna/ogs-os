"use client";

import { useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { FormField, OS_ACTION_CLASS, OS_INPUT_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { actionErrorMessage } from "@/lib/action-error";
import { PAYMENT_STATUS } from "@/lib/finance/finance-formulas";
import { formatPercent, formatVnd, formatYmd, matchSearch } from "@/lib/finance/finance-format";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Mảnh giao diện dùng chung của Finance (OGS-69): định dạng tiền / ngày, chip trạng thái, hộp thoại (portal ra body), ô form,
// thanh tìm + lọc, chạy action (toast + làm mới dữ liệu server).

export { formatPercent, formatVnd, formatYmd, matchSearch };
export { useFinValueLabels, type FinValueLabels } from "@/components/finance/fin-labels";

const PAYMENT_TONE: Record<string, StatusTone> = {
  [PAYMENT_STATUS.PAID]: "green",
  [PAYMENT_STATUS.OVERDUE]: "red",
  [PAYMENT_STATUS.PARTIAL]: "yellow",
  [PAYMENT_STATUS.UNPAID]: "gray",
  [PAYMENT_STATUS.NO_INVOICE]: "gray",
};

/** Mã của trạng thái thanh toán (giá trị máy chủ trả là câu tiếng Việt — PAYMENT_STATUS) → khoá dịch common.paymentStatus. */
const PAYMENT_CODE: Record<string, string> = Object.fromEntries(Object.entries(PAYMENT_STATUS).map(([code, value]) => [value, code]));

/** Tên trạng thái thanh toán theo ngôn ngữ giao diện (OGS-73); giá trị lạ → giữ nguyên. */
export function usePaymentStatusLabel(): (status: string) => string {
  const t = useTranslations("common.paymentStatus");
  return (status) => (PAYMENT_CODE[status] ? t(PAYMENT_CODE[status]) : status);
}

export function PaymentChip({ status }: { status: string }) {
  const label = usePaymentStatusLabel();
  return <StatusChip label={label(status)} tone={PAYMENT_TONE[status] ?? "gray"} />;
}

/** Định dạng tiền / ngày của Finance theo ngôn ngữ giao diện (OGS-73). */
export interface FinFmt {
  vnd: (n: number | null | undefined) => string;
  ymd: (ymd: string | null | undefined) => string;
}

export function useFinFmt(): FinFmt {
  const locale = useAppLocale();
  return { vnd: (n) => formatVnd(n, locale), ymd: (v) => formatYmd(v, locale) };
}

/** Cost Center của khoản chi; thiếu (dữ liệu giả / import — OGS-85) → chip vàng "Thiếu CC". */
export function CostCenterChip({ code }: { code: string | null }) {
  const t = useTranslations("components.finance.financeUi");
  return code ? <StatusChip label={code} tone="gray" /> : <StatusChip label={t("thieuCc")} tone="yellow" />;
}

/** Giá trị lọc "Thiếu Cost Center" ở tab Khoản chi. */
export const NO_COST_CENTER = "__none";

export function UnverifiedChip() {
  const t = useTranslations("components.finance.financeUi");
  return <StatusChip label={t("chuaXacMinh")} tone="yellow" />;
}

export const BTN_GHOST =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-os-line bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";
export const BTN_DANGER =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60";

// ---------- Hộp thoại ----------

export function FinModal({
  open,
  title,
  onClose,
  busy,
  children,
  footer,
  width = 880,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
  footer: ReactNode;
  width?: number;
}) {
  const t = useTranslations("components.finance.financeUi");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, busy, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[92vh] w-full flex-col rounded-xl border border-slate-200 bg-white shadow-2xl"
        style={{ maxWidth: width }}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("dong")}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Nút Hủy + Lưu ở chân hộp thoại. */
export function ModalFooter({ busy, onClose, onSave, saveLabel: saveLabelProp }: { busy: boolean; onClose: () => void; onSave: () => void; saveLabel?: string }) {
  const t = useTranslations("components.finance.financeUi");
  const saveLabel = saveLabelProp ?? t("luu");
  return (
    <>
      <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
        {t("huy")}
      </button>
      <button type="button" onClick={onSave} disabled={busy} className={OS_ACTION_CLASS}>
        {busy ? t("dangLuu") : saveLabel}
      </button>
    </>
  );
}

// ---------- Ô form ----------

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  className,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  type?: "text" | "date" | "url" | "email" | "tel" | "month" | "number";
}) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={OS_INPUT_CLASS}
        {...(type === "number" ? { min: 0, step: 1, inputMode: "numeric" as const } : {})}
      />
    </FormField>
  );
}

export function TextAreaField({ label, value, onChange, className }: { label: string; value: string; onChange: (v: string) => void; className?: string }) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <textarea id={id} rows={2} value={value} onChange={(e) => onChange(e.target.value)} className={cn(OS_INPUT_CLASS, "h-auto min-h-16 py-1.5")} />
    </FormField>
  );
}

/** Ô tiền VND: gõ số, hiện dấu chấm phân cách nghìn. Rỗng → null. */
export function MoneyField({ label, value, onChange, className }: { label: string; value: number | null; onChange: (v: number | null) => void; className?: string }) {
  const locale = useAppLocale();
  const t = useTranslations("components.finance.financeUi");
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <div className="relative">
        <input
          id={id}
          inputMode="numeric"
          value={value === null ? "" : formatVnd(value, locale)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 16);
            onChange(digits ? Number(digits) : null);
          }}
          className={cn(OS_INPUT_CLASS, "pr-7 text-right tabular-nums")}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">{t("d")}</span>
      </div>
    </FormField>
  );
}

/** OGS-250: ô tiền VND được âm (số dư sao kê, Opening / Closing): gõ "-" ở đầu để nhập số âm. Rỗng → null. */
export function SignedMoneyField({ label, value, onChange, className }: { label: string; value: number | null; onChange: (v: number | null) => void; className?: string }) {
  const locale = useAppLocale();
  const t = useTranslations("components.finance.financeUi");
  const id = useId();
  const [negOnly, setNegOnly] = useState(false);
  const shown = value === null ? (negOnly ? "-" : "") : `${value < 0 ? "-" : ""}${formatVnd(Math.abs(value), locale)}`;
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <div className="relative">
        <input
          id={id}
          inputMode="numeric"
          value={shown}
          onChange={(e) => {
            const raw = e.target.value.trim();
            const neg = raw.startsWith("-");
            const digits = raw.replace(/\D/g, "").slice(0, 16);
            setNegOnly(neg && !digits);
            onChange(digits ? (neg ? -Number(digits) : Number(digits)) : null);
          }}
          className={cn(OS_INPUT_CLASS, "pr-7 text-right tabular-nums")}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">{t("d")}</span>
      </div>
    </FormField>
  );
}

/** Ô VAT%: số 0–100, có số lẻ. Rỗng → null. */
export function PercentField({ label, value, onChange, className, placeholder }: { label: string; value: string; onChange: (v: string) => void; className?: string; placeholder?: string }) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <div className="relative">
        <input
          id={id}
          inputMode="decimal"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, "").replace(",", "."))}
          className={cn(OS_INPUT_CLASS, "pr-7 text-right tabular-nums")}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">%</span>
      </div>
    </FormField>
  );
}

/** "10" / "8.5" → number; rỗng → null; sai → NaN (server báo lỗi). */
export function parsePercent(v: string): number | null {
  if (!v.trim()) return null;
  return Number(v);
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder: placeholderProp,
  className,
  allowEmpty,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly CustomSelectOption[];
  placeholder?: string;
  className?: string;
  /** Thêm lựa chọn "— Không chọn —". */
  allowEmpty?: boolean;
}) {
  const t = useTranslations("components.finance.financeUi");
  const placeholder = placeholderProp ?? t("chon");
  const id = useId();
  const opts = allowEmpty ? [{ value: "", label: t("khongChon") }, ...options] : [...options];
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <CustomSelect id={id} size="sm" value={value} onChange={onChange} options={opts} placeholder={placeholder} emptyText={t("khongCoLuaChon")} />
    </FormField>
  );
}

/** Ô chỉ đọc (số tự tính). */
export function ReadonlyField({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="mb-1 text-[11px] font-medium text-slate-500">{label}</p>
      <div className="flex min-h-8 items-center rounded-md border border-dashed border-os-line bg-white px-2.5 text-[12px] tabular-nums text-slate-800">{value}</div>
    </div>
  );
}

// ---------- Thanh tìm + lọc ----------

/** Bộ lọc phụ của thanh tìm / lọc. */
export interface ExtraFilter {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly CustomSelectOption[];
}

export function ListToolbar({
  search,
  onSearch,
  searchPlaceholder,
  filterLabel,
  filter,
  onFilter,
  filterOptions,
  extraFilter,
  action,
}: {
  search: string;
  onSearch: (v: string) => void;
  searchPlaceholder: string;
  filterLabel?: string;
  filter?: string;
  onFilter?: (v: string) => void;
  filterOptions?: readonly CustomSelectOption[];
  /** Bộ lọc thứ hai (vd Loại doanh thu của hóa đơn — OGS-182). "" = tất cả. */
  extraFilter?: ExtraFilter;
  action?: ReactNode;
}) {
  const t = useTranslations("components.finance.financeUi");
  return (
    <div className={cn("mb-3 flex flex-wrap items-center gap-2", MOBILE_FILTER.grid)}>
      <label className={cn("relative min-w-[200px] flex-1 sm:max-w-xs", MOBILE_FILTER.full)}>
        <span className="sr-only">{t("tim")}</span>
        <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={search} onChange={(e) => onSearch(e.target.value)} placeholder={searchPlaceholder} className={cn(OS_INPUT_CLASS, "pl-8")} />
      </label>
      {filterOptions && onFilter && (
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={filterLabel}
            allValue=""
            value={filter ?? ""}
            onChange={onFilter}
            options={[{ value: "", label: t("tatCa") }, ...filterOptions]}
            aria-label={filterLabel}
          />
        </MobileFilterCell>
      )}
      {extraFilter && (
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={extraFilter.label}
            allValue=""
            value={extraFilter.value}
            onChange={extraFilter.onChange}
            options={[{ value: "", label: t("tatCa") }, ...extraFilter.options]}
            aria-label={extraFilter.label}
          />
        </MobileFilterCell>
      )}
      {/* Điện thoại (OGS-261): nút Thêm ở hàng cuối, mép phải (thanh này không có Xóa lọc). */}
      {action && <div className={cn("ml-auto", MOBILE_FILTER.full, "max-sm:flex max-sm:justify-end")}>{action}</div>}
    </div>
  );
}

// ---------- Chạy action ----------

/** Chạy action ghi: báo lỗi bằng toast (câu của server), xong thì làm mới dữ liệu trang. */
export function useFinanceAction() {
  const t = useTranslations("components.finance.financeUi");
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [running, setRunning] = useState(false);
  async function run<T>(fn: () => Promise<T>, okMessage?: string | ((r: T) => string | null)): Promise<T | null> {
    setRunning(true);
    try {
      const result = await fn();
      const msg = typeof okMessage === "function" ? okMessage(result) : okMessage;
      if (msg) toast.success(msg);
      startTransition(() => router.refresh());
      return result;
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocThuLai")));
      return null;
    } finally {
      setRunning(false);
    }
  }
  return { run, busy: busy || running };
}

/** Bảng nhỏ dạng "nhãn: giá trị" cho thông tin chi tiết. */
export function InfoGrid({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2 lg:grid-cols-3">
      {items.map((it) => (
        <div key={it.label} className="flex min-w-0 gap-2">
          <dt className="w-32 shrink-0 text-slate-500">{it.label}</dt>
          <dd className="min-w-0 break-words text-slate-800">{it.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DocLink({ url }: { url: string | null }) {
  const t = useTranslations("components.finance.financeUi");
  if (!url) return <span className="text-slate-400">—</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="text-os-accent underline underline-offset-2 hover:text-os-ink">
      {t("moChungTu")}
    </a>
  );
}
