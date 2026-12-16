"use client";

import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { vnToday } from "@/lib/calendar-time";
import { formatPeriodKey, periodKeyChoices, periodKeyOf, type HrFinPeriodTypeValue } from "@/lib/hr-fin/hr-fin-model";

export interface PeriodValue {
  type: HrFinPeriodTypeValue | null;
  key: string | null;
}

/**
 * Ô "Kỳ" của việc HR & FIN (OGS-148): loại kỳ (Tháng / Quý / Năm) + kỳ cụ thể (tháng: ô chọn tháng; quý / năm: danh sách quanh năm
 * nay). Đổi loại kỳ → kỳ mặc định là kỳ hiện tại của loại mới. Bỏ loại kỳ → xoá cả kỳ.
 */
export function PeriodField({ value, onChange, disabled = false, size = "sm" }: {
  value: PeriodValue;
  onChange: (next: PeriodValue) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const t = useTranslations("components.hrFin.periodField");
  const today = vnToday();
  const typeOptions = [
    { value: "", label: t("khongCoKy") },
    { value: "MONTH", label: t("thang") },
    { value: "QUARTER", label: t("quy") },
    { value: "YEAR", label: t("nam") },
  ];
  function changeType(next: string) {
    if (!next) return onChange({ type: null, key: null });
    const type = next as HrFinPeriodTypeValue;
    onChange({ type, key: periodKeyOf(type, today) });
  }
  const inputClass = size === "sm" ? "h-8 text-[12px]" : "h-10 text-[13px]";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-[130px]">
        <CustomSelect value={value.type ?? ""} onChange={changeType} options={typeOptions} size={size} disabled={disabled} aria-label={t("loaiKy")} />
      </div>
      {value.type === "MONTH" && (
        <input type="month" value={value.key ?? ""} disabled={disabled} aria-label={t("ky")}
          onChange={(e) => onChange({ type: "MONTH", key: e.target.value || null })}
          className={`${inputClass} rounded-md border border-slate-200 bg-white px-2 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:opacity-60`} />
      )}
      {(value.type === "QUARTER" || value.type === "YEAR") && (
        <div className="w-[130px]">
          <CustomSelect value={value.key ?? ""} size={size} disabled={disabled} aria-label={t("ky")}
            onChange={(key) => onChange({ type: value.type, key: key || null })}
            options={[...new Set([...(value.key ? [value.key] : []), ...periodKeyChoices(value.type, today)])].sort().map((key) => ({ value: key, label: formatPeriodKey(key) }))} />
        </div>
      )}
    </div>
  );
}
