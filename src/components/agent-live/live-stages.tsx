"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import { STAGES, stageIndex, stageLabel } from "@/lib/agent/live-model";
import type { AiState } from "@/lib/agent/pipeline";
import { cn } from "@/lib/utils";
import { FOCUS } from "./live-ui";

// Thanh 8 bước của việc trong dây chuyền, luôn kèm tên bước ("Bước 4/8 · UI/UX"). Rê chuột (máy tính) / chạm (điện thoại) → ô nhỏ
// liệt kê đủ 8 bước: đã qua ✓ · đang ở (tô xanh) · chưa tới. `lg` = làn agent, `sm` = panel. Bấm thanh không mở panel của làn.

interface StageBarProps {
  state: AiState | null;
  size?: "lg" | "sm";
  /** Bước việc đã chọn "Bỏ qua" (UI/UX / Tester) — vạch gạch đứt, danh sách ghi "bỏ qua". */
  skipped?: readonly number[];
}

export function StageBar({ state, size = "sm", skipped = [] }: StageBarProps) {
  const at = stageIndex(state);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (at === null) return null;
  const lg = size === "lg";
  return (
    <span ref={wrap} className={cn("group/stages relative flex min-w-0", lg ? "w-full" : "inline-flex shrink-0")}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={popId}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={cn("flex min-w-0 cursor-help flex-wrap items-center rounded-md text-left", lg ? "w-full gap-x-3 gap-y-1.5 py-0.5" : "gap-2", FOCUS)}
      >
        <span aria-hidden className={cn("grid grid-cols-8", lg ? "min-w-[160px] max-w-[340px] flex-1 basis-[200px] gap-1" : "w-[104px] gap-[3px]")}>
          {STAGES.map((name, i) => (
            <span
              key={name}
              className={cn(
                "rounded-full",
                lg ? "h-1.5" : "h-1",
                i < at && (skipped.includes(i) ? "bg-blue-200" : "bg-blue-500"),
                i > at && skipped.includes(i) && "border border-dashed border-slate-300 bg-transparent",
                i === at && (lg ? "bg-blue-600 shadow-[0_0_0_3px_var(--brand-100),0_0_8px_color-mix(in_oklab,var(--brand-600)_35%,transparent)]" : "bg-blue-600 shadow-[0_0_0_2px_var(--brand-100)]"),
                i > at && !skipped.includes(i) && "bg-slate-200",
              )}
            />
          ))}
        </span>
        <span className="whitespace-nowrap text-[13px] tabular-nums text-slate-600">
          Bước {at + 1}/{STAGES.length} · <span className="font-semibold text-slate-900">{STAGES[at]}</span>
        </span>
      </button>
      <span
        id={popId}
        role="group"
        aria-label={`Các bước của việc — đang ở ${stageLabel(at)}`}
        className={cn(
          "absolute left-0 top-full z-30 mt-1.5 w-64 rounded-lg border border-slate-200 bg-white p-1.5 shadow-[0_10px_30px_-10px_rgba(15,23,42,0.25)]",
          open ? "block" : "hidden md:group-hover/stages:block",
        )}
      >
        <span className="block px-2 pb-1 pt-0.5 text-[13px] font-semibold text-slate-700">Các bước của việc</span>
        <ol className="space-y-px">
          {STAGES.map((name, i) => (
            <StageRow key={name} index={i} name={name} at={at} skipped={skipped.includes(i)} />
          ))}
        </ol>
      </span>
    </span>
  );
}

function StageRow({ index, name, at, skipped }: { index: number; name: string; at: number; skipped: boolean }) {
  const past = index < at;
  const now = index === at;
  if (skipped && !now) {
    return (
      <li className="flex items-center gap-2 rounded-md px-2 py-1 text-[13px]">
        <span aria-hidden className="flex size-[18px] shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 text-[11px] font-bold tabular-nums text-slate-400">
          {index + 1}
        </span>
        <span className="min-w-0 flex-1 text-slate-400 line-through">{name}</span>
        <span className="shrink-0 text-[13px] text-slate-500">bỏ qua</span>
      </li>
    );
  }
  return (
    <li className={cn("flex items-center gap-2 rounded-md px-2 py-1 text-[13px]", now && "bg-blue-50")}>
      <span
        aria-hidden
        className={cn(
          "flex size-[18px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums",
          past && "bg-blue-100 text-blue-700",
          now && "bg-blue-600 text-white",
          !past && !now && "border border-slate-300 text-slate-500",
        )}
      >
        {past ? <Check className="size-3" strokeWidth={3} /> : index + 1}
      </span>
      <span className={cn("min-w-0 flex-1", past && "text-slate-600", now && "font-semibold text-blue-700", !past && !now && "text-slate-500")}>{name}</span>
      <span className="sr-only">{past ? "đã qua" : now ? "đang ở bước này" : "chưa tới"}</span>
      {now && <span className="shrink-0 text-[13px] font-medium text-blue-700">đang ở đây</span>}
    </li>
  );
}
