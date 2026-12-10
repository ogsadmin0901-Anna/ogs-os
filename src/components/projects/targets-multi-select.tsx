"use client";

// Ô chọn nhiều chỉ tiêu dự án (cùng dáng CustomSelect) — dùng chung cho "Chỉ tiêu phục vụ" của Epic / Story / Task (EXC-1791) và cột
// "Chỉ tiêu" của bảng Feedback ở tab Discovery của dự án (EXC-2088).

import { useCallback, useRef, useState } from "react";
import { MultiSelectMenu } from "@/components/filters/multi-select-menu";
import { toggleId } from "@/lib/projects/work-item-targets-model";
import { useTranslations } from "next-intl";

/** Trigger hiện tên các chỉ tiêu đã chọn; khoá → chữ hướng dẫn (`hint`). Menu giữ mở để tick liền tay. */
export function TargetsMultiSelect({
  options,
  selected,
  hint,
  disabled,
  onChange,
  label,
  emptyText: emptyTextProp,
  placeholder: placeholderProp,
}: {
  options: { value: string; label: string }[];
  selected: string[];
  hint: string | null;
  disabled: boolean;
  onChange: (next: string[]) => void;
  /** Tên ô (nhãn truy cập + tiêu đề danh sách). */
  label: string;
  /** Chữ trong danh sách khi dự án chưa có chỉ tiêu nào. */
  emptyText?: string;
  /** Chữ trên ô khi chưa chọn chỉ tiêu nào. */
  placeholder?: string;
}) {
  const t = useTranslations("components.projects.targetsMultiSelect");
  const emptyText = emptyTextProp ?? t("duAnNayChuaCo");
  const placeholder = placeholderProp ?? t("chuaChonChiTieu");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const labels = options.filter((o) => selected.includes(o.value)).map((o) => o.label);
  const text = hint ?? (labels.length > 0 ? labels.join(", ") : placeholder);
  const muted = hint !== null || labels.length === 0;
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);
  return (
    <>
      <button ref={triggerRef} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${text}`}
        title={text} disabled={disabled} onClick={() => setOpen((o) => !o)}
        className="flex h-8 w-full min-w-0 items-center gap-1 rounded-md border border-transparent px-2 text-left text-[13px] transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-default disabled:hover:bg-transparent">
        <span className={`min-w-0 flex-1 truncate ${muted ? "text-slate-500" : "text-slate-800"}`}>{text}</span>
        {!disabled && (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden className="shrink-0 text-slate-400">
            <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <MultiSelectMenu open={open && !disabled} anchorRef={triggerRef} options={options} selected={selected}
        onToggle={(v) => onChange(toggleId(selected, v))} onClear={() => onChange([])} onClose={close}
        label={label} searchPlaceholder={t("timChiTieu")} emptyText={emptyText} minWidth={240} />
    </>
  );
}
