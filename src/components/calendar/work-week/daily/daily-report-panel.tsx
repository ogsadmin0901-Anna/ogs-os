"use client";

import { useId, useState } from "react";
import { CheckCircle2, CircleDashed, ClipboardList, LoaderCircle, RotateCw } from "lucide-react";
import { formatDayMonth, VN_WEEKDAY_LONG, dayOfWeek, type Ymd } from "@/lib/calendar-time";
import type { DailyReport } from "@/lib/work-week/types";
import { DailyDayPicker } from "./daily-day-picker";
import { DailyReportEditor } from "./daily-report-editor";
import { canEditReportDate } from "@/lib/work-week/report-rules";
import { defaultReportDay, statusLabel } from "./daily-report-format";
import { DailyReportView } from "./daily-report-view";
import { DailyTeamReports } from "./daily-team-reports";
import { useDailyReport } from "./use-daily-report";

// Calendar → "Tuần làm việc" → Daily Report (docs/calendar/WORK-WEEK.md): chọn ngày trong tuần, báo cáo của người đang xem
// (chính chủ + còn hạn → form nộp / sửa; còn lại → chỉ xem), và "Báo cáo của mọi người" trong ngày đó.
// Gọn trong cột phải ~360px lẫn full width trên điện thoại.

export interface DailyReportPanelProps {
  person: { id: string; name: string; avatarUrl: string | null };
  /** Người xem là chính người đó (hoặc ADMIN). Quyền nộp thật sự do server quyết (report.canEdit — chỉ chính chủ). */
  isSelf: boolean;
  today: string;
  weekStart: string;
}

function StatusChip({ report }: { report: DailyReport | null }) {
  if (!report) return null;
  const submitted = report.submittedAt !== null;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ${
        submitted ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
      }`}
      data-testid="daily-status"
    >
      {submitted ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <CircleDashed className="h-3.5 w-3.5" aria-hidden />}
      {statusLabel(report.submittedAt, report.date)}
    </span>
  );
}

export function DailyReportPanel({ person, isSelf, today, weekStart }: DailyReportPanelProps) {
  // Ngày chọn gắn với tuần: đổi tuần → về ngày mặc định của tuần mới (không cần effect).
  const [picked, setPicked] = useState<{ week: Ymd; day: Ymd } | null>(null);
  const day = picked?.week === weekStart ? picked.day : defaultReportDay(today, weekStart);
  const future = day > today;
  const [listRefresh, setListRefresh] = useState(0);
  const titleId = useId();

  const { report, error, loading, reload, replace } = useDailyReport(person.id, day, !future);

  const onSaved = (next: DailyReport) => {
    replace(next);
    setListRefresh((n) => n + 1);
  };

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:p-4">
      <header className="flex items-start gap-2">
        <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-[13px] font-semibold text-slate-800">
            Daily Report
          </h2>
          <p className="truncate text-[12px] text-slate-500">
            {isSelf ? "" : `${person.name} · `}
            {VN_WEEKDAY_LONG[dayOfWeek(day)]}, {formatDayMonth(day)}
            {day === today ? " (hôm nay)" : ""}
          </p>
        </div>
        {!future && !loading && <StatusChip report={report} />}
      </header>

      <DailyDayPicker weekStart={weekStart} today={today} value={day} onChange={(d) => setPicked({ week: weekStart, day: d })} />

      {future ? (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-[13px] text-slate-600">
          Tuần này chưa bắt đầu — chưa có báo cáo ngày.
        </p>
      ) : loading ? (
        <p className="flex items-center gap-2 py-3 text-[13px] text-slate-600" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> Đang tải báo cáo…
        </p>
      ) : error ? (
        <div className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-700" role="alert">
          {error}{" "}
          <button type="button" onClick={reload} className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline">
            <RotateCw className="h-3 w-3" aria-hidden /> Thử lại
          </button>
        </div>
      ) : report ? (
        report.canEdit ? (
          <DailyReportEditor key={`${report.user.id}|${report.date}`} report={report} onSaved={onSaved} />
        ) : (
          <DailyReportView
            report={report}
            note={
              report.submittedAt === null && report.date < today && !canEditReportDate(report.date, new Date())
                ? "Chưa nộp — đã quá hạn nộp (12:00 hôm sau). Dưới đây là phần tự tổng hợp."
                : undefined
            }
          />
        )
      ) : null}

      {!future && <DailyTeamReports date={day} refreshKey={listRefresh} />}
    </section>
  );
}
