"use client";

import { useMemo, useRef, useState } from "react";
import { MultiSelectMenu, type MultiSelectOption } from "@/components/filters/multi-select-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import { PresenceDot } from "@/components/users/online-dot";
import { useTranslations } from "next-intl";

type Person = { id: string; name: string; avatarUrl?: string | null };

/** Chọn nhiều người (người phối hợp / nhắc ai — OGS-35). Đóng menu mới lưu (1 lần gọi máy chủ). */
export function PeopleMultiField({ label, value, members, onSave, disabled = false, placeholder: placeholderProp }: {
  label: string;
  value: readonly string[];
  members: readonly Person[];
  onSave: (ids: string[]) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const t = useTranslations("components.spaces.taskFields.peopleMultiField");
  const placeholder = placeholderProp ?? t("chuaChon");
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([...value]);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const options = useMemo<MultiSelectOption[]>(
    () => members.map((m) => ({ value: m.id, label: m.name, leading: (
      <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-400 text-[8px] font-bold text-white">
        <PresenceDot userId={m.id} size="sm" />
      </UserAvatar>
    ) })),
    [members],
  );
  const shown = (open ? draft : value).map((id) => byId.get(id)).filter((p): p is Person => !!p);

  function openMenu() {
    setDraft([...value]);
    setOpen(true);
  }
  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) anchorRef.current?.focus();
    const same = draft.length === value.length && draft.every((id) => value.includes(id));
    if (!same) onSave(draft);
  }

  return (
    <>
      <button ref={anchorRef} type="button" disabled={disabled} onClick={openMenu} aria-label={label}
        className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-left text-[12px] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60">
        {shown.length === 0 ? <span className="text-slate-400">{placeholder}</span> : shown.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
            <UserAvatar name={p.name} avatarUrl={p.avatarUrl} className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-400 text-[7px] font-bold text-white">
              <PresenceDot userId={p.id} size="sm" />
            </UserAvatar>
            {p.name}
          </span>
        ))}
      </button>
      <MultiSelectMenu open={open} anchorRef={anchorRef} options={options} selected={draft} label={label}
        searchPlaceholder={t("timNguoi")} emptyText={t("spaceChuaCoThanhVien")}
        onToggle={(id) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))}
        onClear={() => setDraft([])}
        onClose={close} />
    </>
  );
}
