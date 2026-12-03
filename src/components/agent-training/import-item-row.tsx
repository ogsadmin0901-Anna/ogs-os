"use client";

import { useState } from "react";
import { CustomSelect } from "@/components/custom-select";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { Switch } from "@/components/ui/switch";
import { MEMORY_LIMITS } from "@/lib/agent/memory-model";
import type { ImportDraft } from "@/lib/agent-training/import";
import { KIND_LABEL, type MemoryKind } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FIELD, FOCUS, KIND_OPTIONS, TEXTAREA } from "./training-ui";

// 1 mục trong bước xem trước của hộp "Nhập file": sửa tiêu đề / loại / Luôn đưa, mở rộng để sửa tóm tắt + nội dung, bỏ mục.

const DEFAULT_KIND = "default";

interface ImportItemRowProps {
  index: number;
  draft: ImportDraft;
  defaultKind: MemoryKind;
  problems: string[];
  disabled: boolean;
  onChange: (next: ImportDraft) => void;
  onRemove: () => void;
}

export function ImportItemRow({ index, draft, defaultKind, problems, disabled, onChange, onRemove }: ImportItemRowProps) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<ImportDraft>) => onChange({ ...draft, ...patch });
  const kindOptions = [{ value: DEFAULT_KIND, label: `Theo mặc định (${KIND_LABEL[defaultKind]})` }, ...KIND_OPTIONS];

  return (
    <li className={cn("space-y-2 px-4 py-3", problems.length > 0 && "bg-red-50/40")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-6 shrink-0 text-right text-[12px] font-medium tabular-nums text-slate-500">{index + 1}</span>
        <input
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={MEMORY_LIMITS.title + 50}
          disabled={disabled}
          aria-label={`Tiêu đề mục ${index + 1}`}
          className={cn(FIELD, "h-8 min-w-0 flex-1 basis-56 font-medium")}
        />
        <div className="w-full sm:w-52">
          <CustomSelect
            size="sm"
            value={draft.kind ?? DEFAULT_KIND}
            options={kindOptions}
            disabled={disabled}
            aria-label={`Loại mục ${index + 1}`}
            onChange={(v) => set({ kind: v === DEFAULT_KIND ? null : (v as MemoryKind) })}
          />
        </div>
        <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
          <Switch checked={draft.pinned} onChange={(pinned) => set({ pinned })} disabled={disabled} aria-label={`Luôn đưa mục ${index + 1}`} />
          Luôn đưa
        </label>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn("h-8 rounded-md px-2 text-[12px] font-medium text-blue-700 hover:bg-blue-50", FOCUS)}
        >
          {open ? "Thu gọn" : "Sửa nội dung"}
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Bỏ mục ${index + 1}`}
          title="Bỏ mục này"
          className={cn("flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50", FOCUS)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      {open ? (
        <div className="space-y-2 pl-8">
          <input
            value={draft.summary ?? ""}
            onChange={(e) => set({ summary: e.target.value || null })}
            maxLength={MEMORY_LIMITS.summary + 50}
            disabled={disabled}
            placeholder="Tóm tắt một câu (không bắt buộc)"
            aria-label={`Tóm tắt mục ${index + 1}`}
            className={cn(FIELD, "h-8")}
          />
          <AutoGrowTextarea
            value={draft.content}
            onChange={(e) => set({ content: e.target.value })}
            minRows={4}
            disabled={disabled}
            aria-label={`Nội dung mục ${index + 1}`}
            className={cn(TEXTAREA, "font-mono text-[12.5px]")}
          />
        </div>
      ) : (
        <p className="line-clamp-2 pl-8 text-[12px] text-slate-600">
          {draft.summary ? <span className="font-medium text-slate-700">{draft.summary} — </span> : null}
          {draft.content || <span className="italic text-slate-500">(chưa có nội dung)</span>}
        </p>
      )}

      {problems.length > 0 && (
        <ul className="space-y-0.5 pl-8 text-[12px] font-medium text-red-700">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </li>
  );
}
