"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";
import { dayOfWeek, formatDayMonth, weekdayShort, type Ymd } from "@/lib/calendar-time";
import { gridWeeks, groupByDay, inRange, type CalendarW14Entry, type DayRange } from "@/lib/calendar-w14/calendar-w14-model";
import { CalendarModal, ModalBody } from "@/components/spaces/calendar/calendar-modal";
import { EntryBar, EntryChip, EntryTrigger, GoogleBadge } from "./calendar-entry";

// OGS-208 — tab Tháng: lưới 7 cột T2 → CN phủ khoảng Từ / Đến, số ngày ở góc phải trên; ô hôm nay nền nhạt + số đậm; ngày ngoài
// khoảng mờ. Mỗi ô tối đa MAX_IN_CELL mục, còn lại "+N" mở danh sách cả ngày. Màn ≤ 760px: mục chỉ còn thanh màu + danh sách mục
// dưới lưới (Ngày · Mục · Giờ VN, sắp theo ngày).

const MAX_IN_CELL = 4;
/** Thứ tự cột T2 → CN (dayOfWeek: 0 = CN). */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function DayDialog({ day, entries, onOpen, onClose }: { day: Ymd; entries: CalendarW14Entry[]; onOpen: (e: CalendarW14Entry) => void; onClose: () => void }) {
  const t = useTranslations("components.calendar.w14.month");
  const locale = useAppLocale();
  return (
    <CalendarModal title={t("mucNgay", { day: `${weekdayShort(dayOfWeek(day), locale)} ${formatDayMonth(day, locale)}` })} onClose={onClose} width="max-w-md">
      <ModalBody>
        <ul className="space-y-1">
          {entries.map((entry) => (
            <li key={entry.key}>
              <EntryChip
                entry={entry}
                onOpen={(e) => {
                  onClose();
                  onOpen(e);
                }}
              />
            </li>
          ))}
        </ul>
      </ModalBody>
    </CalendarModal>
  );
}

export function MonthTab({
  range,
  today,
  entries,
  onOpen,
}: {
  range: DayRange;
  today: Ymd;
  /** Mục đã lọc (khoảng + PIC), đã sắp. */
  entries: readonly CalendarW14Entry[];
  onOpen: (entry: CalendarW14Entry) => void;
}) {
  const t = useTranslations("components.calendar.w14.month");
  const tEntry = useTranslations("components.calendar.w14.entry");
  const locale = useAppLocale();
  const [openDay, setOpenDay] = useState<Ymd | null>(null);
  const byDay = groupByDay(entries);
  const weeks = gridWeeks(range);
  return (
    <div className="space-y-3" data-calendar-month>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-[12px] font-semibold text-slate-600">
          {WEEKDAY_ORDER.map((d) => (
            <div key={d} className="py-1.5">
              {weekdayShort(d, locale)}
            </div>
          ))}
        </div>
        <div role="grid" aria-label={t("luoiThang")}>
          {weeks.map((week) => (
            <div key={week[0]} role="row" className="grid grid-cols-7 border-b border-slate-100 last:border-b-0">
              {week.map((day) => {
                const list = byDay.get(day) ?? [];
                const outside = !inRange(day, range);
                const isToday = day === today;
                const shown = list.slice(0, MAX_IN_CELL);
                const more = list.length - shown.length;
                return (
                  <div
                    key={day}
                    role="gridcell"
                    aria-label={`${formatDayMonth(day, locale)}${list.length ? ` · ${t("soMuc", { count: list.length })}` : ""}`}
                    className={cn(
                      "flex min-h-[96px] min-w-0 flex-col gap-0.5 border-l border-slate-100 p-1 first:border-l-0 max-[760px]:min-h-[56px]",
                      isToday && "bg-blue-50/70",
                      outside && "opacity-40",
                    )}
                    data-day={day}
                    data-today={isToday ? "true" : undefined}
                    data-outside={outside ? "true" : undefined}
                  >
                    <span className={cn("self-end px-1 text-[12px] tabular-nums text-slate-600", isToday && "font-bold text-blue-700")}>
                      {Number(day.slice(8))}
                    </span>
                    {shown.map((entry) => (
                      <div key={entry.key} className="min-w-0">
                        <div className="max-[760px]:hidden">
                          <EntryChip entry={entry} onOpen={onOpen} />
                        </div>
                        <div className="hidden max-[760px]:block">
                          <EntryBar entry={entry} onOpen={onOpen} />
                        </div>
                      </div>
                    ))}
                    {more > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpenDay(day)}
                        aria-haspopup="dialog"
                        className="self-start rounded px-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                        data-day-more
                      >
                        {t("themMuc", { count: more })}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Điện thoại: danh sách mục của khoảng, sắp theo ngày. */}
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white max-[760px]:block" data-month-list>
        <table className="w-full text-[13px]">
          <caption className="sr-only">{t("danhSachMuc")}</caption>
          <thead className="bg-slate-50 text-left text-[12px] text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-1.5 font-semibold">
                {t("ngay")}
              </th>
              <th scope="col" className="px-3 py-1.5 font-semibold">
                {t("muc")}
              </th>
              <th scope="col" className="px-3 py-1.5 font-semibold">
                {t("gioVn")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.map((entry) => (
              <tr key={entry.key}>
                <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums text-slate-600">{formatDayMonth(entry.day, locale)}</td>
                <td className="px-3 py-2 align-top">
                  <EntryTrigger entry={entry} onOpen={onOpen} className="inline-flex min-w-0 items-center text-slate-800 hover:underline">
                    {entry.source === "google" && <GoogleBadge />}
                    <span className="break-words">{entry.title}</span>
                  </EntryTrigger>
                </td>
                <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums text-slate-600">{entry.time ?? tEntry("khongGio")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openDay && <DayDialog day={openDay} entries={byDay.get(openDay) ?? []} onOpen={onOpen} onClose={() => setOpenDay(null)} />}
    </div>
  );
}
