"use client";

import { useId } from "react";
import { KrNumberInput } from "@/components/goals/kr-number-input";
import { formatKrNumber, krProgressPercent, readKrNumberDraft, type KrNumberDraft } from "@/lib/kr-metric";

// Ô "Current" trong composer update của KR: số đã đạt + "/ Target" + "≈ 60% mục tiêu" (chỉ để tham khảo,
// không tự đổi trạng thái/điểm). Chỉ gửi lên khi khác số hiện tại.

export interface GoalUpdateCurrentFieldProps {
  value: KrNumberDraft;
  onChange: (value: KrNumberDraft) => void;
  target: number | null;
  error: string | null;
  disabled: boolean;
}

export function GoalUpdateCurrentField({ value, onChange, target, error, disabled }: GoalUpdateCurrentFieldProps) {
  const inputId = useId();
  const errorId = useId();
  const parsed = readKrNumberDraft(value);
  const percent = typeof parsed === "number" ? krProgressPercent(parsed, target) : null;

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="flex h-5 items-center text-[12px] font-medium text-slate-500">
        Current
      </label>
      <div className="mt-1.5 flex items-center gap-2">
        <KrNumberInput
          id={inputId}
          value={value}
          onChange={onChange}
          invalid={error != null}
          describedBy={error ? errorId : undefined}
          disabled={disabled}
          placeholder="Chưa có"
          className="h-8 w-28 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:cursor-not-allowed disabled:opacity-50"
        />
        {target != null ? (
          <span className="whitespace-nowrap text-[13px] tabular-nums text-slate-500">/ {formatKrNumber(target)}</span>
        ) : null}
        {percent != null ? (
          <span className="whitespace-nowrap text-[12px] tabular-nums text-slate-500">≈ {percent}% mục tiêu</span>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-[12px] font-medium text-red-600">{error}</p>
      ) : null}
    </div>
  );
}
