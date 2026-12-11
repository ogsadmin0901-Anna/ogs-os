"use client";

import { useCallback, useRef, useState } from "react";
import { MultiSelectMenu, type MultiSelectOption } from "@/components/filters/multi-select-menu";
import { useTranslations } from "next-intl";

interface MultiSelectFilterProps {
  /** Nhãn nút, vd "Sản phẩm". */
  label: string;
  options: readonly MultiSelectOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  searchPlaceholder?: string;
  /** Chân menu luôn có "Chọn tất cả" + "Bỏ chọn" (thay cho "Bỏ chọn" chỉ hiện khi đang chọn). */
  selectAll?: boolean;
}

/**
 * Nút lọc kiểu Jira chọn NHIỀU giá trị (cùng dáng CustomSelect variant="filter"): "Nhãn" khi chưa lọc,
 * "Nhãn: A" / "Nhãn: A +2" + tô xanh khi đang lọc. Menu giữ mở để tick liền nhiều mục.
 */
export function MultiSelectFilter({ label, options, selected, onChange, searchPlaceholder, selectAll = false }: MultiSelectFilterProps) {
  const t = useTranslations("components.filters.multiSelectFilter");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const active = selected.length > 0;
  const firstLabel = active ? options.find((o) => o.value === selected[0])?.label : undefined;

  const toggle = useCallback((value: string) => {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }, [selected, onChange]);
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  return (
    <>
      <button ref={triggerRef} type="button" aria-haspopup="listbox" aria-expanded={open}
        aria-label={active ? t("dangChon", { label, length: selected.length }) : label}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex h-8 max-w-[220px] items-center gap-1 rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${
          active
            ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100"
            : open ? "border-slate-300 bg-slate-50 text-slate-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
        }`}>
        <span className="truncate">
          {label}
          {active && <span className="font-semibold">: {firstLabel ?? selected[0]}</span>}
        </span>
        {selected.length > 1 && (
          <span className="shrink-0 rounded-full bg-blue-600 px-1.5 text-[10px] font-bold leading-4 text-white">+{selected.length - 1}</span>
        )}
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden
          className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""} ${active ? "text-blue-500" : "text-slate-400"}`}>
          <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <MultiSelectMenu open={open} anchorRef={triggerRef} options={options} selected={selected}
        onToggle={toggle} onClose={close} onClear={() => onChange([])} label={label} searchPlaceholder={searchPlaceholder}
        onSelectAll={selectAll ? () => onChange(options.map((o) => o.value)) : undefined} />
    </>
  );
}
