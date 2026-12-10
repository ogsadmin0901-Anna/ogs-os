"use client";

import { AlertTriangle } from "lucide-react";
import type { DailyReport } from "@/lib/work-week/types";
import { DailyAttachmentGallery } from "./daily-attachments";
import { DailyAutoSummary } from "./daily-auto-summary";
import { legacySections } from "./daily-report-format";
import { useTranslations } from "next-intl";

// Báo cáo ngày CHỈ XEM (của người khác / quá hạn sửa): nội dung báo cáo + file đính kèm + phần tự tổng hợp (chụp lúc nộp;
// chưa nộp = số trực tiếp). Báo cáo cũ (thời 3 ô) còn "Ngày mai" / "Vướng mắc" → hiện thành mục nhỏ dưới nội dung.

function LegacySection({ label, text, warn }: { label: string; text: string; warn: boolean }) {
  return (
    <div>
      <h4 className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500">
        {warn && <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden />}
        {label}
      </h4>
      <p
        className={`mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed ${warn ? "rounded-md bg-amber-50 px-2 py-1.5 text-amber-900" : "text-slate-700"}`}
      >
        {text}
      </p>
    </div>
  );
}

export function DailyReportView({ report, note }: { report: DailyReport; note?: string }) {
  const tDailyReportFormat = useTranslations("components.calendar.workWeek.daily.dailyReportFormat");
  const t = useTranslations("components.calendar.workWeek.daily.dailyReportView");
  const submitted = report.submittedAt !== null;
  const text = report.report.trim();
  const legacy = legacySections(tDailyReportFormat, report.legacy);
  return (
    <div className="space-y-3">
      {submitted ? (
        <div className="space-y-2.5" data-testid="daily-report-text">
          {text ? (
            <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700">{text}</p>
          ) : (
            report.attachments.length === 0 && legacy.length === 0 && <p className="text-[13px] italic text-slate-500">{t("khongCoNoiDung")}</p>
          )}
          {legacy.map((s) => (
            <LegacySection key={s.label} label={s.label} text={s.text} warn={s.warn} />
          ))}
          <DailyAttachmentGallery files={report.attachments} />
        </div>
      ) : (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-[13px] text-slate-600">
          {note ?? t("chuaNopBaoCaoDuoi")}
        </p>
      )}
      <DailyAutoSummary auto={report.auto} title={submitted ? t("tuTongHopLucNop") : t("tuTongHop")} />
    </div>
  );
}
