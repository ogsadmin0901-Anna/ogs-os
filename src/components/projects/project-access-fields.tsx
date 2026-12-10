"use client";

// Ô "Ai được xem" + "Người tham gia" của hộp Tạo / Sửa dự án (EXC-1788, spec mục 7). PIC + người tạo luôn có tên, không gỡ được —
// server cũng tự thêm (projectMemberIds). Luật xem: src/lib/projects/project-visibility.ts.

import { useMemo, useRef, useState } from "react";
import { Lock, UserPlus, X } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectMenu } from "@/components/filters/multi-select-menu";
import { OptionAvatar, personOption } from "@/components/ui/person-option";
import type { ProjectPerson } from "@/lib/projects/types";
import type { ProjectVisibility } from "@/lib/projects/project-visibility";
import { SelectField } from "./project-fields";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

const VISIBILITY_OPTIONS = (t: Translate): { value: ProjectVisibility; label: string }[] => ([
  { value: "PUBLIC", label: t("congKhaiMoiNguoiTrong") },
  { value: "PRIVATE", label: t("riengTuChiNguoiTham") },
]);

export function VisibilityField({ value, onChange }: { value: ProjectVisibility; onChange: (v: ProjectVisibility) => void }) {
  const t = useTranslations("components.projects.projectAccessFields");
  return (
    <SelectField label={t("aiDuocXem")}>
      {(id) => (
        <CustomSelect
          size="sm"
          aria-labelledby={id}
          value={value}
          onChange={(v) => onChange(v === "PRIVATE" ? "PRIVATE" : "PUBLIC")}
          options={VISIBILITY_OPTIONS(t).map((o) => ({
            ...o,
            leading: o.value === "PRIVATE" ? <Lock size={13} aria-hidden className="text-slate-500" /> : undefined,
          }))}
        />
      )}
    </SelectField>
  );
}

/**
 * Chọn nhiều người tham gia: người đã chọn hiện thành thẻ (ảnh + tên, × để gỡ — PIC / người tạo không có ×), nút "Thêm người" mở menu
 * chọn nhiều có ô tìm. `people` = thành viên đang hoạt động của space; `known` = người đã có trong danh sách mà không còn trong `people`
 * (rời space…) — vẫn hiện tên.
 */
export function ParticipantsField({
  people,
  selected,
  locked,
  known = [],
  onChange,
}: {
  people: readonly ProjectPerson[];
  selected: readonly string[];
  /** PIC + người tạo — luôn có tên. */
  locked: readonly string[];
  known?: readonly ProjectPerson[];
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations("components.projects.projectAccessFields");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const byId = useMemo(() => new Map([...known, ...people].map((p) => [p.id, p])), [people, known]);
  const shown = useMemo(() => {
    const ids: string[] = [];
    for (const id of [...locked, ...selected]) if (!ids.includes(id)) ids.push(id);
    return ids.flatMap((id) => {
      const person = byId.get(id);
      return person ? [person] : [];
    });
  }, [locked, selected, byId]);
  const lockedSet = useMemo(() => new Set(locked), [locked]);
  // Người khoá không nằm trong menu (không bỏ chọn được) — tránh tick tắt mà không có tác dụng.
  const options = useMemo(() => people.filter((p) => !lockedSet.has(p.id)).map((p) => personOption(p)), [people, lockedSet]);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <SelectField label={t("nguoiThamGia")} hint={t("pICVaNguoiTaoLuon")}>
      {(labelId) => (
        <div className="min-w-0 space-y-2" aria-labelledby={labelId} role="group">
          {shown.length > 0 && (
            <ul className="flex min-w-0 flex-wrap gap-1.5" data-project-participants>
              {shown.map((p) => (
                <li
                  key={p.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white py-0.5 pr-1 pl-0.5 text-[12px] font-medium text-slate-800"
                >
                  <OptionAvatar name={p.name} avatarUrl={p.avatarUrl} />
                  <span className="min-w-0 truncate">{p.name}</span>
                  {lockedSet.has(p.id) ? (
                    <span className="pr-1.5" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onChange(selected.filter((x) => x !== p.id))}
                      aria-label={t("go", { name: p.name })}
                      className="rounded-full p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                    >
                      <X size={12} aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <button
            ref={triggerRef}
            type="button"
            data-project-participants-add
            onClick={() => setOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={open}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <UserPlus size={14} aria-hidden />
            {t("themNguoi")}
          </button>
          <MultiSelectMenu
            open={open}
            anchorRef={triggerRef}
            options={options}
            selected={selected}
            label={t("nguoiThamGia")}
            searchPlaceholder={t("timNguoi")}
            emptyText={t("khongConAiDeThem")}
            onToggle={toggle}
            onClear={() => onChange([])}
            onClose={(ret) => {
              setOpen(false);
              if (ret) triggerRef.current?.focus();
            }}
          />
        </div>
      )}
    </SelectField>
  );
}
