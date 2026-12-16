"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { MultiSelectMenu, type MultiSelectOption } from "@/components/filters/multi-select-menu";

export interface EmployeeOption {
  id: string;
  name: string;
  code: string | null;
}

/**
 * "Nhân viên liên quan" của việc HR & FIN (OGS-148): chọn nhiều hồ sơ nhân viên — chỉ lưu id, tên hiện theo hồ sơ. Đóng menu mới lưu.
 * `selected` = nhân viên đang gắn (kể cả người đã nghỉ, không còn trong `options`).
 */
export function EmployeeMultiField({ value, selected, options, onSave, disabled = false }: {
  value: readonly string[];
  selected: readonly EmployeeOption[];
  options: readonly EmployeeOption[];
  onSave: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("components.hrFin.employeeMultiField");
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([...value]);
  const byId = useMemo(() => new Map([...selected, ...options].map((e) => [e.id, e])), [selected, options]);
  const menuOptions = useMemo<MultiSelectOption[]>(
    () => options.map((e) => ({ value: e.id, label: e.code ? `${e.name} · ${e.code}` : e.name })),
    [options],
  );
  const shown = (open ? draft : value).map((id) => byId.get(id)).filter((e): e is EmployeeOption => !!e);

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) anchorRef.current?.focus();
    const same = draft.length === value.length && draft.every((id) => value.includes(id));
    if (!same) onSave(draft);
  }

  return (
    <>
      <button ref={anchorRef} type="button" disabled={disabled} onClick={() => { setDraft([...value]); setOpen(true); }} aria-label={t("nhanVienLienQuan")}
        className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-left text-[12px] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60">
        {shown.length === 0 ? <span className="text-slate-400">{t("chuaChon")}</span> : shown.map((e) => (
          <span key={e.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{e.name}</span>
        ))}
      </button>
      <MultiSelectMenu open={open} anchorRef={anchorRef} options={menuOptions} selected={draft} label={t("nhanVienLienQuan")}
        searchPlaceholder={t("timNhanVien")} emptyText={t("chuaCoHoSo")}
        onToggle={(id) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))}
        onClear={() => setDraft([])}
        onClose={close} />
    </>
  );
}
