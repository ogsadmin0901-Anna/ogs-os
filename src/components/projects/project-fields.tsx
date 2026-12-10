"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import type { ProjectPerson, ProjectProductRef } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { INPUT } from "./project-ui";
import { useTranslations } from "next-intl";

// Ô nhập dùng chung của các hộp Tạo / Sửa dự án, chỉ tiêu, thêm việc.

export const FIELD_LABEL = "block text-[13px] font-medium text-slate-700";
export const NO_VALUE = "";

/** Nhãn + ô (CustomSelect cần aria-labelledby → render-prop nhận id nhãn). */
export function SelectField({ label, children, hint }: { label: ReactNode; children: (labelId: string) => ReactNode; hint?: ReactNode }) {
  const labelId = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <p id={labelId} className={FIELD_LABEL}>
        {label}
      </p>
      {children(labelId)}
      {hint && <div className="text-[12px] text-slate-500">{hint}</div>}
    </div>
  );
}

/** Ô chọn người làm: người thật, rồi bot AI (`isAgent`) ở nhóm "Agent" phía dưới. PIC dự án: chỉ truyền người (humansOnly). */
export function PersonSelect({
  members,
  value,
  onChange,
  labelId,
  emptyLabel: emptyLabelProp,
  size = "sm",
  disabled,
  "aria-label": ariaLabel,
}: {
  members: readonly ProjectPerson[];
  value: string;
  onChange: (v: string) => void;
  labelId?: string;
  emptyLabel?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const t = useTranslations("components.projects.projectFields");
  const emptyLabel = emptyLabelProp ?? t("chuaGiao");
  return (
    <CustomSelect
      size={size}
      aria-labelledby={labelId}
      aria-label={ariaLabel}
      disabled={disabled}
      value={value}
      onChange={onChange}
      options={[{ value: NO_VALUE, label: emptyLabel, leading: <EmptyOptionAvatar /> }, ...personOptions(members)]}
    />
  );
}

/** Người thật (bỏ bot AI) — ô PIC dự án; bot lên plan chọn ở ô "Agent lên plan". */
export const humansOnly = (people: readonly ProjectPerson[]): ProjectPerson[] => people.filter((p) => !p.isAgent);

export function ProductSelect({
  products,
  value,
  onChange,
  labelId,
}: {
  products: readonly ProjectProductRef[];
  value: string;
  onChange: (v: string) => void;
  labelId: string;
}) {
  const t = useTranslations("components.projects.projectFields");
  return (
    <CustomSelect
      size="sm"
      aria-labelledby={labelId}
      value={value}
      onChange={onChange}
      options={[{ value: NO_VALUE, label: t("khongGanSanPham") }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
    />
  );
}

/** Ngày không bắt buộc; có cả 2 thì kết thúc phải từ ngày bắt đầu trở đi. */
export const isValidRange = (start: string, end: string): boolean => !start || !end || end >= start;

/** 2 ô ngày "Bắt đầu" / "Kết thúc" (không bắt buộc) dưới 1 nhãn nhóm; báo lỗi khi kết thúc trước bắt đầu. */
export function DateRangeFields({
  label,
  start,
  end,
  onStart,
  onEnd,
  hint,
}: {
  label: string;
  start: string;
  end: string;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
  hint?: ReactNode;
}) {
  const t = useTranslations("components.projects.projectFields");
  const startId = useId();
  const endId = useId();
  const invalid = !isValidRange(start, end);
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className={FIELD_LABEL}>{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <label htmlFor={startId} className="mb-1 block text-[12px] text-slate-600">
            {t("batDau")}
          </label>
          <input id={startId} type="date" value={start} onChange={(e) => onStart(e.target.value)} className={cn(INPUT, "tabular-nums")} />
        </div>
        <div className="min-w-0">
          <label htmlFor={endId} className="mb-1 block text-[12px] text-slate-600">
            {t("ketThuc")}
          </label>
          <input
            id={endId}
            type="date"
            min={start || undefined}
            value={end}
            aria-invalid={invalid}
            onChange={(e) => onEnd(e.target.value)}
            className={cn(INPUT, "tabular-nums")}
          />
        </div>
      </div>
      {invalid && (
        <p role="alert" className="text-[12px] font-medium text-rose-700">
          {t("ngayKetThucPhaiTu")}
        </p>
      )}
      {hint && !invalid && <div className="text-[12px] text-slate-500">{hint}</div>}
    </fieldset>
  );
}

// ---------- Ô nhập số kiểu Việt ----------
// Phần nguyên có dấu chấm ngăn nghìn ("200.000.000"), số lẻ dùng dấu phẩy ("4,5"). Trống = null (khác 0).

const GROUP = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const SHOWN = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 4 });
/** Tối đa 13 chữ số phần nguyên (dưới 10 nghìn tỷ) — đủ cho doanh thu, không tràn số. */
const MAX_DIGITS = 13;
const MAX_FRACTION = 4;

/** Chữ người dùng gõ → chữ hiện lại (đã thêm dấu chấm ngăn nghìn) + giá trị số. Dấu chấm coi là ngăn nghìn, dấu phẩy là số lẻ. */
export function parseNumberText(text: string): { text: string; value: number | null } {
  const cleaned = text.replace(/[^\d,]/g, "");
  const [rawWhole = "", ...rest] = cleaned.split(",");
  const whole = rawWhole.replace(/^0+(?=\d)/, "").slice(0, MAX_DIGITS);
  const hasComma = rest.length > 0;
  const fraction = rest.join("").slice(0, MAX_FRACTION);
  if (!whole && !fraction) return { text: hasComma ? "0," : "", value: null };
  const shownWhole = whole ? GROUP.format(Number(whole)) : "0";
  return {
    text: hasComma ? `${shownWhole},${fraction}` : shownWhole,
    value: Number(`${whole || "0"}.${fraction || "0"}`),
  };
}

export const NUMBER_FIELD =
  "h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-right text-[13px] tabular-nums text-slate-800 outline-none transition-colors " +
  "placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-rose-400";

interface NumberFieldProps {
  value: number | null;
  onChange: (value: number | null) => void;
  /** Đơn vị nhỏ bên phải ô ("người", "đ"). */
  suffix?: string;
  className?: string;
  inputClassName?: string;
  invalid?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

export function NumberField({
  value,
  onChange,
  suffix,
  className,
  inputClassName,
  invalid,
  placeholder,
  autoFocus,
  onKeyDown,
  ...aria
}: NumberFieldProps) {
  // Đang gõ → giữ chữ đã định dạng của lần gõ cuối ("4,"); rời ô thì hiện lại theo giá trị.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null ? "" : SHOWN.format(value));
  const unit = suffix?.trim();
  return (
    <div className={cn("relative", className)}>
      <input
        {...aria}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={shown}
        aria-invalid={invalid || undefined}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          const parsed = parseNumberText(e.target.value);
          setDraft(parsed.text);
          onChange(parsed.value);
        }}
        onBlur={() => setDraft(null)}
        className={cn(NUMBER_FIELD, unit && (unit.length > 2 ? "pr-14" : "pr-8"), inputClassName)}
      />
      {unit && (
        <span
          className="pointer-events-none absolute right-2.5 top-1/2 max-w-[3.25rem] -translate-y-1/2 truncate text-[12px] leading-none text-slate-500"
          aria-hidden
        >
          {unit}
        </span>
      )}
    </div>
  );
}
