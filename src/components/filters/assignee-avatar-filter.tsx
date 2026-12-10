"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { avatarColor } from "@/components/goals/goal-ui";
import { MultiSelectMenu, type MultiSelectOption } from "@/components/filters/multi-select-menu";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { NO_ASSIGNEE, type Ref } from "@/lib/backlog-filter";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

/** Số avatar hiện thẳng trên thanh lọc; còn lại nằm trong chip "+N". */
const DEFAULT_MAX_VISIBLE = 5;
const UNASSIGNED_LABEL = (t: Translate) => (t("chuaGan"));
/** Ô chọn PIC (tìm theo tên, chọn nhiều) đứng cạnh hàng avatar — owner 2026-11-17: thêm, không thay avatar. */
const PIC_LABEL = "PIC";

export function FilterAvatar({ person, size = 24 }: { person: Ref | null; size?: number }) {
  const font = Math.max(8, Math.round(size * 0.36));
  if (!person) {
    return (
      <span className="flex items-center justify-center rounded-full border border-dashed border-slate-400 bg-white text-slate-500"
        style={{ width: size, height: size }}>
        <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0116 0v1" /></svg>
      </span>
    );
  }
  return (
    <UserAvatar name={person.name} avatarUrl={person.avatarUrl}
      className={`flex items-center justify-center rounded-full font-bold text-white ${avatarColor(person.name)}`}
      style={{ width: size, height: size, fontSize: font }} />
  );
}

interface AssigneeAvatarFilterProps {
  /** Người lọc được, đã xếp thứ tự (người đang xem đứng đầu). */
  people: readonly Ref[];
  /** userId | NO_ASSIGNEE */
  selected: readonly string[];
  onChange: (next: string[]) => void;
  currentUserId?: string | null;
  maxVisible?: number;
}

/**
 * Lọc PIC kiểu Jira: chồng avatar (bấm để bật/tắt, chọn nhiều) + chip "+N" mở menu
 * tìm kiếm đủ MỌI người còn lại kèm "Chưa gán"; chip sáng lên + đếm khi có người ẩn đang được chọn.
 * Kèm ô chọn "PIC" (đủ mọi người + Chưa gán, tìm theo tên) và nút nhanh "Chỉ việc của tôi".
 */
export function AssigneeAvatarFilter({ people, selected, onChange, currentUserId, maxVisible = DEFAULT_MAX_VISIBLE }: AssigneeAvatarFilterProps) {
  const t = useTranslations("components.filters.assigneeAvatarFilter");
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const [shown, hidden] = useMemo(() => [people.slice(0, maxVisible), people.slice(maxVisible)], [people, maxVisible]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const hiddenSelected = selected.filter((v) => v === NO_ASSIGNEE || hidden.some((p) => p.id === v)).length;
  const me = currentUserId ? people.find((p) => p.id === currentUserId) : undefined;
  const onlyMine = !!me && selected.length === 1 && selected[0] === me.id;

  const toggle = useCallback((value: string) => {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }, [selected, onChange]);

  const overflowOptions = useMemo<MultiSelectOption[]>(() => [
    { value: NO_ASSIGNEE, label: UNASSIGNED_LABEL(t), leading: <FilterAvatar person={null} size={22} /> },
    ...hidden.map((p) => ({ value: p.id, label: p.id === currentUserId ? t("toi", { name: p.name }) : p.name, leading: <FilterAvatar person={p} size={22} /> })),
  ], [t, hidden, currentUserId]);

  const allOptions = useMemo<MultiSelectOption[]>(() => [
    { value: NO_ASSIGNEE, label: UNASSIGNED_LABEL(t), leading: <FilterAvatar person={null} size={20} /> },
    ...people.map((p) => ({ value: p.id, label: p.id === currentUserId ? t("toi", { name: p.name }) : p.name, leading: <FilterAvatar person={p} size={20} /> })),
  ], [t, people, currentUserId]);

  const closeMenu = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) chipRef.current?.focus();
  }, []);

  if (people.length === 0) return null;

  const ring = "ring-2 ring-blue-600 ring-offset-1 ring-offset-white z-10 -translate-y-px";
  const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:z-20";

  return (
    <div className="flex items-center gap-2">
      <MultiSelectFilter label={PIC_LABEL} options={allOptions} selected={selected} onChange={onChange} searchPlaceholder={t("timNguoi")} />
      <div role="group" aria-label={t("locTheoPIC")} className="flex items-center -space-x-1">
        {shown.map((p) => {
          const isOn = selectedSet.has(p.id);
          return (
            <button key={p.id} type="button" aria-pressed={isOn} title={p.name} aria-label={t("locTheo", { name: p.name })}
              onClick={() => toggle(p.id)}
              className={`relative rounded-full border-2 border-white transition-transform duration-150 hover:z-10 hover:-translate-y-0.5 ${isOn ? ring : ""} ${focus}`}>
              <FilterAvatar person={p} />
            </button>
          );
        })}
        {hidden.length === 0 ? (
          <button type="button" aria-pressed={selectedSet.has(NO_ASSIGNEE)} title={UNASSIGNED_LABEL(t)} aria-label={t("locViec", { value: UNASSIGNED_LABEL(t).toLowerCase() })}
            onClick={() => toggle(NO_ASSIGNEE)}
            className={`relative rounded-full border-2 border-white transition-transform duration-150 hover:z-10 hover:-translate-y-0.5 ${selectedSet.has(NO_ASSIGNEE) ? ring : ""} ${focus}`}>
            <FilterAvatar person={null} />
          </button>
        ) : (
          <button ref={chipRef} type="button" aria-haspopup="listbox" aria-expanded={open}
            aria-label={t("themNguoiKhac", { length: hidden.length, value: hiddenSelected > 0 ? t("dangChon", { hiddenSelected }) : "" })}
            title={t("nguoiKhacChuaGan")} onClick={() => setOpen((o) => !o)}
            className={`relative flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-white px-1 text-[10px] font-semibold transition-colors ${
              hiddenSelected > 0 ? `bg-blue-50 text-blue-700 ${ring}` : open ? "bg-slate-300 text-slate-800" : "bg-slate-200 text-slate-600 hover:bg-slate-300"
            } ${focus}`}>
            +{hidden.length}
            {hiddenSelected > 0 && (
              <span aria-hidden className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[9px] font-bold leading-none text-white">
                {hiddenSelected}
              </span>
            )}
          </button>
        )}
      </div>
      {me && (
        <button type="button" aria-pressed={onlyMine} onClick={() => onChange(onlyMine ? [] : [me.id])}
          className={`h-7 whitespace-nowrap rounded-md px-2 text-[12px] font-medium transition-colors ${onlyMine ? "bg-blue-600 text-white hover:bg-blue-700" : "text-slate-600 hover:bg-slate-100"} focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500`}>
          {t("chiViecCuaToi")}
        </button>
      )}
      <MultiSelectMenu open={open} anchorRef={chipRef} options={overflowOptions} selected={selected}
        onToggle={toggle} onClose={closeMenu} label={PIC_LABEL} searchPlaceholder={t("timNguoi")}
        onClear={() => onChange(selected.filter((v) => v !== NO_ASSIGNEE && !hidden.some((p) => p.id === v)))} />
    </div>
  );
}
