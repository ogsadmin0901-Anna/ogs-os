"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { MonthPicker } from "@/components/ui/month-picker";
import { cn } from "@/lib/utils";
import { colorClashes, GOOGLE_COLOR, personColor, type CalendarW14Person, type DayRange } from "@/lib/calendar-w14/calendar-w14-model";

// OGS-208 — thanh lọc trang Lịch: Tháng · Từ ngày · Đến ngày · PIC (mặc định Tất cả nhân sự) + hàng chú thích màu theo nhân sự, cuối hàng
// "G Google Calendar". Lọc 1 PIC → tên người khác mờ đi. 2 người đang hiện cùng màu → báo trùng màu.

const ALL = "all";
const DATE_INPUT =
  "h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-red-400";

export function CalendarFilterBar({
  month,
  range,
  pic,
  people,
  rangeMessage,
  loading,
  onMonth,
  onRange,
  onPic,
}: {
  /** "YYYY-MM" đang chọn; null = Từ / Đến đã sửa tay khác tháng. */
  month: string | null;
  range: DayRange;
  pic: string | null;
  people: readonly CalendarW14Person[];
  /** Lỗi khoảng Từ / Đến (đã dịch) — null = hợp lệ. */
  rangeMessage: string | null;
  loading: boolean;
  onMonth: (month: string) => void;
  onRange: (range: DayRange) => void;
  onPic: (pic: string | null) => void;
}) {
  const t = useTranslations("components.calendar.w14.filter");
  const fromId = useId();
  const toId = useId();
  const picId = useId();
  const errorId = useId();
  const options = [{ value: ALL, label: t("tatCaNhanSu") }, ...people.map((p) => ({ value: p.id, label: p.name }))];
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5" data-calendar-filter>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-slate-600">{t("thang")}</span>
          <MonthPicker value={month} onPick={onMonth} active={month !== null} placeholder={t("chonThang")} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={fromId} className="text-[12px] font-medium text-slate-600">
            {t("tuNgay")}
          </label>
          <input
            id={fromId}
            type="date"
            value={range.from}
            onChange={(e) => e.target.value && onRange({ ...range, from: e.target.value })}
            aria-invalid={rangeMessage ? true : undefined}
            aria-describedby={rangeMessage ? errorId : undefined}
            className={DATE_INPUT}
            data-filter-from
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={toId} className="text-[12px] font-medium text-slate-600">
            {t("denNgay")}
          </label>
          <input
            id={toId}
            type="date"
            value={range.to}
            onChange={(e) => e.target.value && onRange({ ...range, to: e.target.value })}
            aria-invalid={rangeMessage ? true : undefined}
            aria-describedby={rangeMessage ? errorId : undefined}
            className={DATE_INPUT}
            data-filter-to
          />
        </div>
        <div className="flex min-w-[200px] flex-col gap-1">
          <span id={picId} className="text-[12px] font-medium text-slate-600">
            {t("pic")}
          </span>
          <CustomSelect
            value={pic ?? ALL}
            onChange={(value) => onPic(value === ALL ? null : value)}
            options={options}
            size="sm"
            aria-labelledby={picId}
          />
        </div>
        {loading && (
          <span className="pb-2 text-[12px] text-slate-500" role="status" data-calendar-loading>
            {t("dangTai")}
          </span>
        )}
      </div>
      {rangeMessage && (
        <p id={errorId} role="alert" className="mt-1.5 text-[12px] text-red-600">
          {rangeMessage}
        </p>
      )}
    </div>
  );
}

export function CalendarLegend({ people, pic }: { people: readonly CalendarW14Person[]; pic: string | null }) {
  const t = useTranslations("components.calendar.w14.filter");
  const clashes = colorClashes(people);
  return (
    <div className="space-y-1" data-calendar-legend>
      <ul aria-label={t("chuThich")} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-slate-700">
        {people.map((person) => (
          <li
            key={person.id}
            className={cn("inline-flex items-center gap-1.5", pic !== null && pic !== person.id && "opacity-40")}
            data-legend-person={person.id}
            data-legend-dim={pic !== null && pic !== person.id ? "true" : undefined}
          >
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: personColor(person.id).solid }} />
            {person.name}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5" data-legend-google>
          <span
            aria-hidden
            className="inline-flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold text-white"
            style={{ backgroundColor: GOOGLE_COLOR.solid }}
          >
            G
          </span>
          {t("googleCalendar")}
        </li>
      </ul>
      {clashes.length > 0 && (
        <p
          className="text-[12px] text-amber-700"
          data-legend-clash
          title={clashes.map(([a, b]) => `${a.name} · ${b.name}`).join("\n")}
        >
          {t("trungMau")}
        </p>
      )}
    </div>
  );
}
