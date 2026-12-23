"use client";

import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { cn } from "@/lib/utils";
import { splitMonthKey, withMonth, withYear, yearOptions } from "@/lib/filters/year-month-model";

// OGS-229 — bộ lọc Năm + Tháng dùng chung (2 ô chọn gọn h-8 đứng cạnh nhau, không xuống dòng — đặt trong hàng lọc cuộn ngang).
// Giá trị "YYYY-MM"; đổi Năm giữ Tháng, đổi Tháng giữ Năm. Không có "Cả năm". Luật thuần: src/lib/filters/year-month-model.ts.

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function YearMonthFilter({
  value,
  onChange,
  today,
  yearsBefore,
  yearsAfter,
  className,
}: {
  /** Tháng đang chọn "YYYY-MM". */
  value: string;
  onChange: (month: string) => void;
  /** Ngày hôm nay "YYYY-MM-DD" — mốc danh sách năm. */
  today: string;
  /** Số năm trước / sau năm nay trong ô Năm (mặc định 3 / 1). */
  yearsBefore?: number;
  yearsAfter?: number;
  className?: string;
}) {
  const t = useTranslations("components.ui.yearMonthFilter");
  const { year, month } = splitMonthKey(value);
  const years = yearOptions(value, today, yearsBefore, yearsAfter).map((y) => ({ value: String(y), label: String(y) }));
  const months = MONTHS.map((m) => ({ value: String(m), label: t("thangSo", { m }) }));
  return (
    <div role="group" aria-label={t("nhom")} className={cn("flex shrink-0 items-center gap-1.5", className)} data-year-month-filter>
      <div className="w-[84px] shrink-0">
        <CustomSelect value={String(year)} onChange={(v) => onChange(withYear(value, Number(v)))} options={years} size="sm" aria-label={t("nam")} />
      </div>
      <div className="w-[108px] shrink-0">
        <CustomSelect value={String(month)} onChange={(v) => onChange(withMonth(value, Number(v)))} options={months} size="sm" aria-label={t("thang")} />
      </div>
    </div>
  );
}
