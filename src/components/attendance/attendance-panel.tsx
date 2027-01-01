"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, FilePen } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { InlineLoadError, ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { AttendanceToday, formatWorkDate } from "@/components/attendance/attendance-today";
import { useAttendance } from "@/components/attendance/use-attendance";
import { OT_BTN_SECONDARY } from "@/components/attendance/ot-shared";
import {
  CorrectionRequestDialog,
  MyCorrectionsSection,
  useMyCorrections,
  type CorrectionTarget,
} from "@/components/attendance/correction-request";
import { cn } from "@/lib/utils";
import {
  compareMonth,
  monthKey,
  parseMonthParam,
  shiftMonth,
  splitMinutes,
  vnClock,
  type AttendanceDayApi,
  type YearMonth,
} from "@/lib/attendance/attendance-model";

// Tab "Chấm công của tôi" của trang Chấm công & OT (OGS-194): khối hôm nay + lịch sử theo tháng (mặc định tháng này, nút tháng trước /
// tháng sau — không đi quá tháng này). Mỗi dòng: ngày, giờ IN, giờ OUT ("—" nếu trống), tổng giờ (chỉ khi có đủ IN và OUT).
// OGS-193: dòng có IN muộn hơn giờ vào ca + ngưỡng (máy chủ tính — cờ `late`) có nhãn "Vào trễ" cạnh giờ IN.
// OGS-423: CHỈ THÊM nút «Đề nghị chỉnh công» — trên từng ngày đã qua (cột cuối) và ở đầu khối lịch sử (cho ngày không có dòng chấm công),
// + khối «Đề nghị chỉnh công của tôi» bên dưới. Phần còn lại giữ nguyên.

const NAV_BTN =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-os-line bg-os-surface text-os-ink transition-colors hover:bg-os-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 disabled:cursor-not-allowed disabled:opacity-40";

export function AttendancePanel({ currentMonth }: { currentMonth: string }) {
  const t = useTranslations("components.attendance");
  const locale = useLocale();
  const thisMonth: YearMonth = parseMonthParam(currentMonth, new Date()) ?? { year: 2000, month: 1 };
  const [ym, setYm] = useState<YearMonth>(thisMonth);
  const month = monthKey(ym);
  const { data, loading, loadFailed, busy, actionError, reload, act } = useAttendance(month);
  const atCurrent = compareMonth(ym, thisMonth) >= 0;
  const history = data && data.month === month ? data.items : null;
  const corrections = useMyCorrections();
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  const today = data?.today.work_date ?? null;
  const openCorrection = (r?: AttendanceDayApi) =>
    setCorrecting(r ? { date: r.work_date, checkIn: vnClock(r.check_in_at) ?? "", checkOut: vnClock(r.check_out_at) ?? "" } : { date: "", checkIn: "", checkOut: "" });

  const columns: OsColumn<AttendanceDayApi>[] = [
    { key: "date", header: t("colDate"), mobile: "title", cell: (r) => <span className="capitalize">{formatWorkDate(r.work_date, locale, "short")}</span> },
    {
      key: "in",
      header: t("colIn"),
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="tabular-nums">{vnClock(r.check_in_at) ?? t("empty")}</span>
          {r.late && (
            <span data-attendance-late>
              <StatusChip label={t("late")} tone="yellow" />
            </span>
          )}
        </span>
      ),
    },
    { key: "out", header: t("colOut"), cell: (r) => <span className="tabular-nums">{vnClock(r.check_out_at) ?? t("empty")}</span> },
    {
      key: "total",
      header: t("colTotal"),
      cell: (r) => <span className="tabular-nums">{r.worked_minutes === null ? t("empty") : t("total", splitMinutes(r.worked_minutes))}</span>,
    },
    {
      key: "correct",
      header: t("colCorrection"),
      cell: (r) => {
        if (!today || r.work_date >= today) return null;
        const pending = corrections.pendingDates.has(r.work_date);
        return (
          <button
            type="button"
            data-correction-open={r.work_date}
            disabled={pending}
            onClick={() => openCorrection(r)}
            className={cn(OT_BTN_SECONDARY, "h-8 px-2.5 text-[12px]")}
          >
            {pending ? t("correctionPending") : t("correctionRequest")}
          </button>
        );
      },
    },
  ];

  return (
    <div data-attendance-panel>
      <SectionCard title={t("todayTitle")}>
        {data ? (
          <AttendanceToday today={data.today} busy={busy} actionError={actionError} onAct={(kind) => void act(kind)} />
        ) : loading ? (
          <ScreenLoading rows={1} />
        ) : loadFailed ? (
          <InlineLoadError message={t("loadError")} onRetry={() => void reload()} />
        ) : null}
      </SectionCard>

      <SectionCard
        title={t("historyTitle")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {today && (
              <button type="button" data-correction-open="new" onClick={() => openCorrection()} className={cn(OT_BTN_SECONDARY, "h-8 px-2.5 text-[12px]")}>
                <FilePen size={14} aria-hidden />
                {t("correctionRequest")}
              </button>
            )}
            <button type="button" aria-label={t("prevMonth")} title={t("prevMonth")} onClick={() => setYm((v) => shiftMonth(v, -1))} className={NAV_BTN}>
              <ChevronLeft size={16} aria-hidden />
            </button>
            <span data-attendance-month={month} className="min-w-[104px] text-center text-[14px] font-semibold tabular-nums text-os-ink">
              {t("monthLabel", { month: String(ym.month).padStart(2, "0"), year: ym.year })}
            </span>
            <button
              type="button"
              aria-label={t("nextMonth")}
              title={t("nextMonth")}
              disabled={atCurrent}
              onClick={() => setYm((v) => shiftMonth(v, 1))}
              className={NAV_BTN}
            >
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
        }
      >
        {history ? (
          history.length === 0 ? (
            <ScreenEmpty title={t("historyEmpty")} hint={t("historyEmptyHint")} />
          ) : (
            <OsTable columns={columns} rows={history} rowKey={(r) => r.work_date} />
          )
        ) : loading ? (
          <ScreenLoading variant="table" rows={5} />
        ) : loadFailed ? (
          <ScreenError title={t("loadError")} onRetry={() => void reload()} />
        ) : null}
      </SectionCard>

      <MyCorrectionsSection state={corrections} />

      {today && (
        <CorrectionRequestDialog
          key={correcting ? `${correcting.date}-${correcting.checkIn}` : "closed"}
          target={correcting}
          today={today}
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null);
            toast.success(t("correctionSent"));
            void corrections.reload();
          }}
        />
      )}
    </div>
  );
}
