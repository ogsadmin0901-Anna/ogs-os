"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { addDays, dayOfWeek, weekdayShort, type Ymd } from "@/lib/calendar-time";
import {
  formatCalendarDay,
  formatCalendarWeek,
  entryClosed,
  weekOverlaps,
  type CalendarW14Entry,
  type CalendarW14Kind,
  type DayRange,
} from "@/lib/calendar-w14/calendar-w14-model";
import { STATUS_LABEL } from "@/components/my-tasks/my-work-format";
import { BTN_OUTLINE } from "@/components/spaces/calendar/calendar-modal";
import { CLOSED_TITLE, EntryTrigger, GoogleBadge, MeetingBadge } from "./calendar-entry";
import { useMeetingLabels } from "@/components/meetings/meeting-labels";
import { cn } from "@/lib/utils";
import { NoResults } from "./no-results";

// OGS-208 — tab Tuần: bảng Ngày · Mục · Loại · Giờ VN · PIC · Trạng thái của tuần T2 → CN đang chọn (trong khoảng Từ / Đến), nút ‹ ›
// đổi tuần (khoá khi tuần kề nằm ngoài khoảng). Sự kiện / Live / Google để trống ô trạng thái. OGS-229: ngày "1/12/2026" · "1 Dec 2026".
// OGS-239: việc Hoàn thành / Đã huỷ → tên gạch ngang.

export const KIND_LABEL_KEY: Record<CalendarW14Kind, string> = { task: "loaiViec", subtask: "loaiViecCon", event: "loaiSuKien", live: "loaiLive" };

export function WeekTab({
  weekStart,
  range,
  entries,
  onWeek,
  onOpen,
}: {
  weekStart: Ymd;
  range: DayRange;
  /** Mục đã lọc (khoảng + PIC), đã sắp — tab tự cắt theo tuần. */
  entries: readonly CalendarW14Entry[];
  onWeek: (weekStart: Ymd) => void;
  onOpen: (entry: CalendarW14Entry) => void;
}) {
  const t = useTranslations("components.calendar.w14.week");
  const tEntry = useTranslations("components.calendar.w14.entry");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const weekEnd = addDays(weekStart, 6);
  const rows = entries.filter((e) => e.day >= weekStart && e.day <= weekEnd);
  const prev = addDays(weekStart, -7);
  const next = addDays(weekStart, 7);
  const statusLabel = STATUS_LABEL(tFormat);
  const meetingLabels = useMeetingLabels();
  return (
    <div className="space-y-2" data-calendar-week={weekStart}>
      <div className="flex items-center gap-2">
        <button type="button" className={BTN_OUTLINE} onClick={() => onWeek(prev)} disabled={!weekOverlaps(prev, range)} aria-label={t("tuanTruoc")} data-week-prev>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <button type="button" className={BTN_OUTLINE} onClick={() => onWeek(next)} disabled={!weekOverlaps(next, range)} aria-label={t("tuanSau")} data-week-next>
          <ChevronRight size={16} aria-hidden />
        </button>
        <h2 className="text-[14px] font-semibold text-slate-800" aria-live="polite">
          {formatCalendarWeek(weekStart, locale)}
        </h2>
      </div>
      {rows.length === 0 ? (
        <NoResults />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="bg-slate-50 text-left text-[12px] text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">{t("ngay")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{t("muc")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{t("loai")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{t("gioVn")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{t("pic")}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{t("trangThai")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((entry) => (
                <tr key={entry.key} data-week-row={entry.key}>
                  <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums text-slate-600">
                    {weekdayShort(dayOfWeek(entry.day), locale)} {formatCalendarDay(entry.day, locale)}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <EntryTrigger entry={entry} onOpen={onOpen} className="inline-flex min-w-0 items-center font-medium text-slate-800 hover:underline">
                      {entry.source === "google" && <GoogleBadge />}
                      {entry.meetingStatus && <MeetingBadge />}
                      <span className={cn("break-words", entryClosed(entry) && CLOSED_TITLE)} data-entry-closed={entryClosed(entry) ? "true" : undefined}>
                        {entry.title}
                      </span>
                    </EntryTrigger>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 align-top text-slate-600">{entry.meetingStatus ? tEntry("cuocHop") : t(KIND_LABEL_KEY[entry.kind])}</td>
                  <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums text-slate-600">
                    {entry.time ? (entry.endTime ? `${entry.time}–${entry.endTime}` : entry.time) : tEntry("khongGio")}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 align-top text-slate-700">{entry.pic?.name ?? tEntry("chuaGiao")}</td>
                  <td className="whitespace-nowrap px-3 py-2 align-top text-slate-600" data-week-status>
                    {entry.status ? statusLabel[entry.status] : entry.meetingStatus ? meetingLabels.status(entry.meetingStatus) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
