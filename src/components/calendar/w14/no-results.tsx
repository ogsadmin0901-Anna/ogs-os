"use client";

import { SearchX } from "lucide-react";
import { useTranslations } from "next-intl";

/** "Không có kết quả cho bộ lọc này." — dùng chung cho 4 tab trang Lịch (OGS-208). */
export function NoResults() {
  const t = useTranslations("components.calendar.w14.filter");
  return (
    <p
      role="status"
      data-calendar-no-results
      className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-[13px] text-slate-600"
    >
      <SearchX size={16} aria-hidden className="text-slate-400" />
      {t("khongCoKetQua")}
    </p>
  );
}
