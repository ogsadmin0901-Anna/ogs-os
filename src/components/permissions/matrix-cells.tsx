"use client";

import { Check } from "lucide-react";
import { PAIR_LEVELS, type PairLevel } from "./matrix-model";
import { useTranslations } from "next-intl";

/** Trạng thái ô quyền đơn: có (tick) · tự có (quyền ngầm) · cố định (luôn bật / vai trò toàn quyền) · không. */
export type CheckState = "on" | "implied" | "fixed" | "off";

interface CheckCellProps {
  label: string;
  state: CheckState;
  /** Không sửa được (chỉ xem / đang lưu) — ô vẫn hiện đúng trạng thái. */
  disabled: boolean;
  onChange: (on: boolean) => void;
}

const BOX = "pointer-events-none flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-colors";

const BOX_STATE: Record<CheckState, string> = {
  on: "border-blue-600 bg-blue-600 text-white",
  implied: "border-blue-200 bg-blue-50 text-blue-600",
  fixed: "border-slate-200 bg-slate-100 text-slate-500",
  off: "border-slate-300 bg-white text-transparent",
};

/**
 * Ô tick tuỳ biến: input thật (opacity 0) phủ lên ô vẽ — bàn phím, trình đọc màn hình, Playwright `check()` đều dùng
 * input chuẩn. Ô "tự có" vẫn tick + khoá, kèm chữ "tự có" để thấy lý do không bỏ được.
 */
export function CheckCell({ label, state, disabled, onChange }: CheckCellProps) {
  const t = useTranslations("components.permissions.matrixCells");
  const checked = state !== "off";
  const locked = state === "implied" || state === "fixed";
  const interactive = !locked && !disabled;
  return (
    <span className="inline-flex items-center gap-1">
      <span className="relative inline-flex">
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          disabled={locked || disabled}
          onChange={(e) => onChange(e.target.checked)}
          className={`peer absolute inset-0 m-0 h-full w-full opacity-0 ${interactive ? "cursor-pointer" : "cursor-not-allowed"}`}
        />
        <span
          aria-hidden
          className={`${BOX} ${BOX_STATE[state]} ${interactive && state === "off" ? "peer-hover:border-blue-400" : ""} ${
            interactive && state === "on" ? "peer-hover:bg-blue-700" : ""
          } peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500/40 peer-focus-visible:ring-offset-1`}
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </span>
      </span>
      {state === "implied" && <span className="text-[10px] font-semibold text-blue-700">{t("tuCo")}</span>}
    </span>
  );
}

interface LevelPickerProps {
  /** Tên nhóm chọn, vd "Thành viên: Sửa việc". */
  label: string;
  /** name của nhóm radio — duy nhất trên trang. */
  name: string;
  value: PairLevel;
  disabled: boolean;
  onChange: (level: PairLevel) => void;
}

const SEGMENT = "pointer-events-none block whitespace-nowrap rounded px-1.5 py-[3px] text-[11px] font-medium leading-4 transition-colors";

function segmentClass(level: PairLevel, selected: boolean, disabled: boolean): string {
  if (!selected) return disabled ? "text-slate-400" : "text-slate-500 peer-hover:bg-slate-100 peer-hover:text-slate-700";
  if (disabled) return "bg-slate-200 text-slate-700";
  if (level === "all") return "bg-blue-600 text-white shadow-sm";
  if (level === "own") return "bg-blue-100 text-blue-800";
  return "bg-slate-200/80 text-slate-700";
}

/** Bộ chọn 3 mức cho cặp "của mình" / "của người khác": Không · Của mình · Tất cả (radio thật, phím mũi tên đổi mức). */
export function LevelPicker({ label, name, value, disabled, onChange }: LevelPickerProps) {
  const tMatrixModel = useTranslations("components.permissions.matrixModel");
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={`inline-flex gap-0.5 rounded-md border p-0.5 ${disabled ? "border-slate-200 bg-slate-50" : "border-slate-200 bg-white"}`}
    >
      {PAIR_LEVELS(tMatrixModel).map((level) => {
        const selected = value === level.value;
        return (
          <label key={level.value} title={level.title} className="relative inline-flex">
            <input
              type="radio"
              name={name}
              value={level.value}
              checked={selected}
              disabled={disabled}
              onChange={() => onChange(level.value)}
              className={`peer absolute inset-0 m-0 h-full w-full opacity-0 ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}
            />
            <span
              className={`${SEGMENT} ${segmentClass(level.value, selected, disabled)} peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500/40`}
            >
              {level.label}
            </span>
          </label>
        );
      })}
    </div>
  );
}
