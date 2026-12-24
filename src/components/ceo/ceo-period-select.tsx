"use client";

import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { isYear, monthOptions, periodYear, withYear, yearOptions } from "@/lib/ceo/ceo-ops-model";

// OGS-240 (Anna bổ sung 24/12): MỘT kiểu lọc thời gian cho mọi tab Tổng quan CEO có lọc thời gian (Điều hành, Hiệu suất công việc):
// ô Năm + ô Tháng ("Cả năm" = mọi tháng của năm, đứng đầu; rồi "Tháng 01/2026" … "Tháng 12/2026"). Kỳ = "YYYY-MM" hoặc "YYYY".
// Đổi năm giữ nguyên lựa chọn tháng. Chữ tháng lấy từ messages (bản VI "Tháng 12/2026" — không dùng ô tháng của trình duyệt vì hiện
// tiếng Anh "December 2026"). Điện thoại: 2 ô chung 1 hàng, mỗi ô 1 nửa; máy tính: rộng cố định.

export function CeoPeriodSelect({ period, today, onChange }: { period: string; today: string; onChange: (period: string) => void }) {
  const t = useTranslations("components.ceo.period");
  const year = periodYear(period);
  const years = yearOptions(today, period).map((y) => ({ value: y, label: y }));
  const months = monthOptions(year).map((m) => ({
    value: m,
    label: isYear(m) ? t("caNam") : t("thang", { month: m.slice(5, 7), year: m.slice(0, 4) }),
  }));

  return (
    <div className="flex w-full min-w-0 gap-3 sm:w-auto">
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[110px] sm:flex-none">
        <span>{t("namLabel")}</span>
        <CustomSelect size="sm" aria-label={t("namLabel")} value={year} options={years} onChange={(v) => onChange(withYear(period, v))} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[150px] sm:flex-none">
        <span>{t("thangLabel")}</span>
        <CustomSelect size="sm" aria-label={t("thangLabel")} value={period} options={months} onChange={onChange} />
      </div>
    </div>
  );
}
