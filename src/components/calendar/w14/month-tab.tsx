"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";
import { weekdayShort, type Ymd } from "@/lib/calendar-time";
import { dayDots, formatCalendarDay, gridWeeks, groupByDay, inRange, type CalendarW14Entry, type DayRange } from "@/lib/calendar-w14/calendar-w14-model";
import { CalendarModal, ModalBody } from "@/components/spaces/calendar/calendar-modal";
import { EntryChip, usePersonColors } from "./calendar-entry";

// OGS-208 — tab Tháng: lưới 7 cột T2 → CN phủ khoảng Từ / Đến, số ngày ở góc phải trên; ô hôm nay nền nhạt + số đậm; ngày ngoài
// khoảng mờ. Máy tính: mỗi ô tối đa MAX_IN_CELL mục, còn lại "+N" mở danh sách cả ngày.
// OGS-229 — điện thoại (≤ 760px): ô ngày chỉ có tối đa 3 chấm màu PIC + số mục của ngày (ngày không có mục để trống); bấm ô mở hộp danh
// sách mục của ngày (cùng hộp "+N" của máy tính). Bỏ bảng danh sách dưới lưới. Mục đã lọc quyền ở máy chủ — hộp chỉ có mục người xem thấy.
// OGS-350 — bấm chỗ trống trong ô ngày (trong khoảng đang xem) → form Tạo việc điền sẵn Ngày làm = ngày đó (`onCreateDay`): ô không có
// mục = cả ô; ô có mục (khung rộng) = phần trống dưới các mục; điện thoại ô có mục mở hộp danh sách như cũ, hộp có nút "Tạo việc ngày này".

const MAX_IN_CELL = 4;
const MAX_DOTS = 3;
/** Thứ tự cột T2 → CN (dayOfWeek: 0 = CN). */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function DayDialog({
  day,
  entries,
  onOpen,
  onClose,
  onCreate,
}: {
  day: Ymd;
  entries: CalendarW14Entry[];
  onOpen: (e: CalendarW14Entry) => void;
  onClose: () => void;
  onCreate?: (day: Ymd) => void;
}) {
  const t = useTranslations("components.calendar.w14.month");
  const locale = useAppLocale();
  return (
    <CalendarModal title={t("mucNgay", { day: formatCalendarDay(day, locale) })} onClose={onClose} width="max-w-md">
      <ModalBody>
        {onCreate && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreate(day);
            }}
            aria-haspopup="dialog"
            className="mb-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            data-day-dialog-create
          >
            <Plus size={15} aria-hidden />
            {t("taoViecNgayNay")}
          </button>
        )}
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
  onCreateDay,
}: {
  range: DayRange;
  today: Ymd;
  /** Mục đã lọc (khoảng + PIC), đã sắp. */
  entries: readonly CalendarW14Entry[];
  onOpen: (entry: CalendarW14Entry) => void;
  /** OGS-350: bấm chỗ trống trong ô ngày → form Tạo việc (Ngày làm = ngày đó). */
  onCreateDay?: (day: Ymd) => void;
}) {
  const t = useTranslations("components.calendar.w14.month");
  const locale = useAppLocale();
  const colors = usePersonColors();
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
                    aria-label={`${formatCalendarDay(day, locale)}${list.length ? ` · ${t("soMuc", { count: list.length })}` : ""}`}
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
                    <div className="contents max-[760px]:hidden">
                      {shown.map((entry) => (
                        <div key={entry.key} className="min-w-0">
                          <EntryChip entry={entry} onOpen={onOpen} />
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
                    {onCreateDay && !outside && (
                      // Chỗ trống của ô: ô trống → cả ô (mọi cỡ màn); ô có mục → phần dưới các mục (điện thoại: ô có mục mở hộp danh sách).
                      <button
                        type="button"
                        onClick={() => onCreateDay(day)}
                        aria-haspopup="dialog"
                        aria-label={t("taoViecNgay", { day: formatCalendarDay(day, locale) })}
                        title={t("taoViecNgay", { day: formatCalendarDay(day, locale) })}
                        className={cn(
                          "min-h-4 w-full flex-1 rounded-md hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                          list.length > 0 && "max-[760px]:hidden",
                        )}
                        data-day-create
                      />
                    )}
                    {list.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpenDay(day)}
                        aria-haspopup="dialog"
                        aria-label={t("moNgay", { day: formatCalendarDay(day, locale), count: list.length })}
                        className="hidden min-h-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 max-[760px]:flex"
                        data-day-open
                      >
                        <span className="flex items-center gap-0.5" aria-hidden>
                          {dayDots(list, colors, MAX_DOTS).map((color, i) => (
                            <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color.solid }} />
                          ))}
                        </span>
                        <span className="text-[11px] font-semibold tabular-nums leading-none text-slate-700" aria-hidden data-day-count>
                          {list.length}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {openDay && <DayDialog day={openDay} entries={byDay.get(openDay) ?? []} onOpen={onOpen} onClose={() => setOpenDay(null)} onCreate={onCreateDay} />}
    </div>
  );
}
