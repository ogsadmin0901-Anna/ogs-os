"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { RADAR_MONEY_MAX } from "@/lib/ceo/radar-model";
import { rangeChange } from "@/components/ceo/radar/radar-settings-model";
import { useRadarEmptyText } from "@/components/ceo/radar/radar-ui";

// Thông số số của CEO Radar (OGS-303, Anna 27/12): thanh kéo ngang + ô nhập NẰM CẠNH NHAU (cả trên iPhone). Kéo hay gõ đều đổi cùng 1 giá
// trị. Ô nhập nhận số lớn hơn đầu thanh kéo (thanh kéo chỉ là khoảng hay dùng). Tiền: số nguyên, dấu chấm hàng nghìn. `nullable`: xoá trắng
// ô = chưa đặt (hiện N/A), không coi là 0.
// OGS-308: chỉ đổi giá trị khi người dùng thật sự kéo / gõ — sự kiện thanh kéo báo đúng số đang hiện, hay rời ô nhập mà chưa gõ gì, thì bỏ
// qua (không bật "Có thay đổi chưa lưu"). Ô tiền rộng theo số chữ số (≥ 9,5rem, ≤ 60% hàng) để số 12 chữ số hiện đủ ở màn 390px.

type Kind = "money" | "percent" | "number";

export interface SliderFieldProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min: number;
  /** Đầu thanh kéo. */
  max: number;
  step: number;
  kind: Kind;
  /** Trần ô nhập (mặc định: tiền → RADAR_MONEY_MAX, còn lại → max). */
  inputMax?: number;
  nullable?: boolean;
  disabled?: boolean;
  /** OGS-338: chỉ nhận số nguyên (số khách, số người) — gõ 2,5 → 3. */
  integer?: boolean;
}

/** Chữ người gõ → số (tiền bỏ mọi dấu; %/số nhận dấu phẩy hoặc chấm thập phân). "" → null. */
export function parseFieldInput(text: string, kind: Kind, locale: string): number | null {
  const raw = text.trim();
  if (!raw) return null;
  if (kind === "money") {
    const digits = raw.replace(/\D/g, "");
    return digits ? Number(digits) : null;
  }
  const normalized = locale === "vi" ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function SliderField({ label, value, onChange, min, max, step, kind, inputMax, nullable = false, disabled = false, integer = false }: SliderFieldProps) {
  const t = useTranslations("components.ceo.radar");
  const f = useFormat();
  const na = useRadarEmptyText();
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const upper = inputMax ?? (kind === "money" ? RADAR_MONEY_MAX : max);
  const shown = value === null ? "" : kind === "money" || integer ? f.number(value, 0) : f.number(value, 2);

  const commit = (raw: string) => {
    if (text === null) return; // chưa gõ gì → giữ nguyên
    setText(null);
    const n = parseFieldInput(raw, kind, f.locale);
    if (n === null) {
      onChange(nullable ? null : min);
      return;
    }
    const clamped = Math.min(Math.max(n, min), upper);
    onChange(kind === "money" || integer ? Math.round(clamped) : Math.round(clamped * 100) / 100);
  };

  return (
    <div className="min-w-0">
      <label htmlFor={`${id}-input`} className="mb-1 block text-[12px] font-medium text-[#b9cdb9]">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.min(Math.max(value ?? min, min), max)}
          disabled={disabled}
          aria-label={t("settings.sliderAria", { label })}
          onChange={(e) => {
            const next = rangeChange(e.target.value, value, min, max);
            if (next !== null) onChange(next);
          }}
          className="h-11 min-w-0 flex-1 cursor-pointer accent-[#c5f27a] disabled:cursor-not-allowed"
        />
        <input
          id={`${id}-input`}
          type="text"
          inputMode={kind === "money" ? "numeric" : "decimal"}
          autoComplete="off"
          value={text ?? shown}
          placeholder={nullable ? na : undefined}
          disabled={disabled}
          aria-label={t("settings.inputAria", { label })}
          onChange={(e) => setText(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
          }}
          style={kind === "money" ? { width: `max(9.5rem, calc(${(text ?? shown).length}ch + 1.25rem))` } : undefined}
          className={`h-10 shrink-0 rounded-lg border border-[#3d5a44] bg-[#152218] px-2 text-right text-[14px] tabular-nums text-[#e6f2df] placeholder:text-[#6f8a73] focus:border-[#c5f27a] focus:outline-none ${kind === "money" ? "max-w-[60%]" : "w-[5.5rem]"}`}
        />
      </div>
    </div>
  );
}
