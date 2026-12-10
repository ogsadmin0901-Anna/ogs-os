"use client";

import { LoaderCircle } from "lucide-react";
import { CalendarModal, ModalBody } from "@/components/spaces/calendar/calendar-modal";
import { UserAvatar } from "@/components/ui/user-avatar";
import { formatDayMonth, dayOfWeek, type Ymd, weekdayLong } from "@/lib/calendar-time";
import type { WeekPerson } from "@/lib/work-week/types";
import { statusLabel } from "./daily-report-format";
import { DailyReportView } from "./daily-report-view";
import { useDailyReport } from "./use-daily-report";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Popup (portal ra body — CalendarModal) xem báo cáo ngày đầy đủ của 1 người trong danh sách "Báo cáo của mọi người".

export function DailyPersonModal({ person, date, onClose }: { person: WeekPerson; date: Ymd; onClose: () => void }) {
  const locale = useAppLocale();
  const tDailyReportFormat = useTranslations("components.calendar.workWeek.daily.dailyReportFormat");
  const t = useTranslations("components.calendar.workWeek.daily.dailyPersonModal");
  const { report, error, loading, reload } = useDailyReport(person.id, date);

  return (
    <CalendarModal
      width="max-w-xl"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <UserAvatar
            name={person.name}
            avatarUrl={person.avatarUrl}
            className="h-7 w-7 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[11px] font-bold text-white"
          />
          <span className="min-w-0 truncate">{t("dailyReport", { name: person.name })}</span>
        </span>
      }
      subtitle={
        <>
          {weekdayLong(dayOfWeek(date), locale)}, {formatDayMonth(date, locale)}
          {report && <> · {statusLabel(tDailyReportFormat, report.submittedAt, report.date, locale)}</>}
        </>
      }
    >
      <ModalBody>
        {loading && (
          <p className="flex items-center gap-2 text-[13px] text-slate-600" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> {t("dangTai")}
          </p>
        )}
        {error && (
          <div className="text-[13px] text-red-700" role="alert">
            {error}{" "}
            <button type="button" onClick={reload} className="font-medium text-blue-600 hover:underline">
              {t("thuLai")}
            </button>
          </div>
        )}
        {report && <DailyReportView report={report} />}
      </ModalBody>
    </CalendarModal>
  );
}
