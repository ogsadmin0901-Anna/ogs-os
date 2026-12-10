"use client";

import { useCallback, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { Popover } from "./popover";
import { normalize } from "./feedback-view";
import { useTranslations } from "next-intl";

export type PickerOption = { value: string; label: string; prefix?: string };

interface Props {
  value: string | null;
  options: PickerOption[];
  placeholder: string;
  disabled?: boolean;
  /** Cho phép tạo giá trị mới từ ô tìm (vd Theme). */
  allowCreate?: boolean;
  /** Hiện nút xoá giá trị (về null). */
  clearable?: boolean;
  compact?: boolean;
  width?: number;
  onChange: (value: string | null) => void;
}

/** Ô chọn có tìm kiếm (không dấu), popup `fixed` để không bị bảng cắt. */
export function SelectPicker({ value, options, placeholder, disabled, allowCreate, clearable = true, compact, width = 260, onChange }: Props) {
  const t = useTranslations("components.feedback.selectPicker");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const btnRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const current = options.find((o) => o.value === value) ?? (value ? { value, label: value } : null);

  const needle = normalize(query);
  const shown = needle ? options.filter((o) => normalize(`${o.prefix ?? ""} ${o.label}`).includes(needle)) : options;
  const canCreate = allowCreate && query.trim() !== "" && !options.some((o) => normalize(o.label) === needle);

  function pick(v: string | null) {
    close();
    if (v !== value) onChange(v);
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setOpen((v) => !v);
        }}
        className={`group flex w-full items-center gap-2 rounded-md border text-left text-[13px] focus:border-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
          compact ? "min-h-[32px] border-transparent px-2 py-1 hover:border-slate-200 hover:bg-white" : "min-h-[36px] border-slate-200 bg-white px-2.5 py-1.5 hover:border-slate-300"
        }`}
      >
        {current ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-slate-800">
            {current.prefix && <span className="shrink-0 text-[12px] font-medium text-slate-400">{current.prefix}</span>}
            <span className="truncate">{current.label}</span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-slate-400">{placeholder}</span>
        )}
        <ChevronDown size={14} aria-hidden className={`shrink-0 text-slate-400 ${compact ? "opacity-0 group-hover:opacity-100" : ""}`} />
      </button>

      {open && (
        <Popover anchorRef={btnRef} onClose={close} width={width} maxHeight={340}>
          <div className="relative border-b border-slate-100 p-2">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (shown[0]) pick(shown[0].value);
                else if (canCreate) pick(query.trim());
              }}
              placeholder={allowCreate ? t("searchOrCreate") : t("search")}
              className="h-8 w-full rounded-md border border-slate-300 pl-8 pr-2 text-[13px] outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto py-1">
            {needle && <li className="px-3 pb-1 pt-1.5 text-[11px] font-semibold text-slate-500">{t("searchResultsOf", { length: shown.length, length2: options.length })}</li>}
            {shown.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  onClick={() => pick(o.value)}
                  className={`flex w-full items-center gap-3 px-3 py-1.5 text-left text-[13px] hover:bg-slate-100 ${o.value === value ? "font-semibold text-blue-800" : "text-slate-800"}`}
                >
                  {o.prefix && <span className="w-16 shrink-0 truncate text-[12px] font-medium text-slate-400">{o.prefix}</span>}
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.value === value && <Check size={14} className="shrink-0 text-blue-600" />}
                </button>
              </li>
            ))}
            {canCreate && (
              <li>
                <button type="button" onClick={() => pick(query.trim())} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-blue-700 hover:bg-blue-50">
                  <Plus size={14} /> {t("create", { query: query.trim() })}
                </button>
              </li>
            )}
            {shown.length === 0 && !canCreate && <li className="px-3 py-3 text-center text-[12px] text-slate-400">{t("khongCoKetQua")}</li>}
          </ul>
          {clearable && value && (
            <button type="button" onClick={() => pick(null)} className="flex items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-[12px] text-slate-500 hover:bg-slate-50">
              <X size={13} /> {t("clear")}
            </button>
          )}
        </Popover>
      )}
    </>
  );
}
