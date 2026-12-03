"use client";

import type { ReactNode } from "react";
import { REPO_KINDS, type RepoKind } from "@/lib/agent/repo-model";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";

// Mảnh giao diện dùng chung của tab Repo (Users → Agent AI → Repo): nhãn loại repo, ô nhập có 1 dòng giải thích, chip bật / tắt.

export const KIND_LABEL: Record<RepoKind, string> = {
  web: "Web",
  backend: "Backend (API)",
  mobile: "Mobile (Android / iOS)",
  other: "Khác",
};

export const KIND_OPTIONS = REPO_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }));

/** Loại chỉ kiểm code, chưa chạy thử app được (chưa có máy ảo). */
export const CODE_ONLY_KINDS: readonly RepoKind[] = ["mobile"];

export const MONO_FIELD = "font-mono text-[12.5px]";

/** Ô nhập + nhãn + 1 dòng giải thích (id gợi ý = `${id}-hint` để ô nhập trỏ aria-describedby). */
export function Field({ id, label, hint, children, className }: { id: string; label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <label htmlFor={id} className="block text-[12px] font-medium text-slate-500">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-[12px] leading-snug text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Tiêu đề 1 phần trong hộp sửa repo. */
export function FormSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-slate-200 px-6 py-5 first:border-t-0">
      <div>
        <h3 className="text-[13px] font-semibold text-slate-800">{title}</h3>
        {hint && <p className="text-[12px] text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Chọn nhiều bằng chip bật / tắt (ít lựa chọn: repo chạy trước, space). */
export function ToggleChips({
  options,
  value,
  onChange,
  disabled,
  label,
  empty,
}: {
  options: { value: string; label: string; title?: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  label: string;
  empty: string;
}) {
  if (options.length === 0) return <p className="text-[12px] text-slate-500">{empty}</p>;
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            title={o.title}
            disabled={disabled}
            onClick={() => toggle(o.value)}
            className={cn(
              "h-7 max-w-full truncate rounded-md border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50",
              FOCUS,
              on ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function PreviewBadge({ on, codeOnly }: { on: boolean; codeOnly: boolean }) {
  if (on) {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-px text-[11px] font-semibold text-emerald-700">
        {codeOnly ? "Máy ảo" : "Có"}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-px text-[11px] font-semibold text-slate-500"
      title={codeOnly ? "Mobile: chưa bật chạy thử trên máy ảo Android — Tester chỉ kiểm code" : "Chưa khai cách chạy thử — Tester chỉ kiểm code"}
    >
      Không
    </span>
  );
}
