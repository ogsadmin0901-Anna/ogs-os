"use client";

import { AGENT_ROLES, MEMORY_KINDS } from "@/lib/agent/memory-model";
import { KIND_LABEL, ROLE_LABEL, roleLabel, type MemoryKind, type TrainingSpace } from "@/lib/agent-training/types";
import { formatDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";

// Mảnh giao diện dùng chung của trang Kiến thức (Users → Agent AI): chip loại / vai / Luôn đưa, chọn nhiều vai, nhãn phạm vi, ngày.

export const FIELD =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20";
export const TEXTAREA =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20";
export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";
export const PRIMARY_BUTTON = cn(
  "inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);
export const SECONDARY_BUTTON = cn(
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);

export const KIND_OPTIONS = MEMORY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));

/** "Dùng chung" + từng space (giá trị "" = dùng chung). */
export function scopeOptions(spaces: TrainingSpace[]) {
  return [{ value: "", label: "Dùng chung mọi space" }, ...spaces.map((s) => ({ value: s.id, label: `${s.key} — ${s.name}` }))];
}

/** dd/mm/yyyy */
export function shortDate(iso: string): string {
  return formatDate(iso).slice(9);
}

export function KindChip({ kind }: { kind: MemoryKind }) {
  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-px text-[11px] font-medium text-slate-600">
      {KIND_LABEL[kind]}
    </span>
  );
}

export function RoleChips({ roles }: { roles: string[] }) {
  if (roles.length === 0) return <span className="text-[11px] font-medium text-slate-500">Dùng chung</span>;
  return (
    <>
      {roles.map((r) => (
        <span key={r} className="inline-flex items-center rounded border border-slate-200 px-1.5 py-px text-[11px] font-medium text-slate-600">
          {roleLabel(r)}
        </span>
      ))}
    </>
  );
}

export function PinnedMark() {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-px text-[11px] font-semibold text-blue-700"
      title="Agent nhận mục này ở mọi lượt chạy"
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6Z" />
      </svg>
      Luôn đưa
    </span>
  );
}

/** "Dùng chung" (mọi vai) hoặc chọn 1 / nhiều vai. */
export function RolePicker({ value, onChange, disabled }: { value: string[]; onChange: (roles: string[]) => void; disabled?: boolean }) {
  const toggle = (role: string) => onChange(value.includes(role) ? value.filter((r) => r !== role) : [...value, role]);
  return (
    <div role="group" aria-label="Vai áp dụng" className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        aria-pressed={value.length === 0}
        disabled={disabled}
        onClick={() => onChange([])}
        title="Mọi agent đều dùng mục này"
        className={cn(
          "h-7 rounded-md border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50",
          FOCUS,
          value.length === 0 ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
        )}
      >
        Dùng chung
      </button>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-slate-200" />
      {AGENT_ROLES.map((role) => {
        const on = value.includes(role);
        return (
          <button
            key={role}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => toggle(role)}
            className={cn(
              "h-7 rounded-md border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50",
              FOCUS,
              on ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
            )}
          >
            {ROLE_LABEL[role]}
          </button>
        );
      })}

    </div>
  );
}
