"use client";

import { useId, useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { YearMonthFilter } from "@/components/ui/year-month-filter";
import { cn } from "@/lib/utils";
import { COMPANY_START_DATE, clampStartDate } from "@/lib/company-start";
import type { MyWorkScope } from "@/lib/my-work-types";
import { ScopeToggle } from "@/components/my-tasks/my-tasks-header";
import {
  GOOGLE_COLOR,
  personColor,
  type CalendarW14PicPerson,
  type CalendarW14Person,
  type DayRange,
  type PersonColors,
} from "@/lib/calendar-w14/calendar-w14-model";

// OGS-229 — hàng lọc trang Lịch: Năm · Tháng (YearMonthFilter dùng chung) · PIC · nút "Tuỳ chọn" trên 1 hàng, tràn thì vuốt ngang (không
// xuống dòng). Từ ngày / Đến ngày nằm trong "Tuỳ chọn" (đóng sẵn) — sửa tay khác tháng thì nút Tuỳ chọn sáng. Chú thích màu: chip nhỏ, 1
// hàng cuộn ngang, cuối hàng "G Google Calendar"; lọc 1 PIC → người khác mờ. Không còn dòng báo trùng màu (màu cấp không trùng).
// OGS-239: đầu hàng có ô phạm vi Của tôi / Team / Toàn công ty (như màn Việc của tôi) — chỉ hiện khi người xem có hơn 1 phạm vi.

const ALL = "all";
/** Hàng 1 dòng cuộn ngang (cùng CSS thanh tab OGS-227): không trôi dọc, vuốt ngang không kéo trang. */
export const ROW_SCROLL_CLASS = "os-no-scrollbar flex flex-nowrap items-center overflow-x-auto overflow-y-hidden overscroll-x-contain touch-pan-x";
const DATE_INPUT =
  "h-8 rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-red-400";

export function CalendarFilterBar({
  month,
  customRange,
  range,
  pic,
  people,
  rangeMessage,
  loading,
  today,
  onMonth,
  onRange,
  onPic,
  scopes,
  scope,
  onScope,
}: {
  /** "YYYY-MM" đang xem (Từ / Đến sửa tay → tháng của ngày Từ). */
  month: string;
  /** Từ / Đến đã sửa tay khác trọn 1 tháng. */
  customRange: boolean;
  range: DayRange;
  pic: string | null;
  people: readonly CalendarW14PicPerson[];
  /** Lỗi khoảng Từ / Đến (đã dịch) — null = hợp lệ. */
  rangeMessage: string | null;
  loading: boolean;
  today: string;
  onMonth: (month: string) => void;
  onRange: (range: DayRange) => void;
  onPic: (pic: string | null) => void;
  /** Phạm vi người xem được chọn (OGS-239). */
  scopes: readonly MyWorkScope[];
  scope: MyWorkScope;
  onScope: (scope: MyWorkScope) => void;
}) {
  const t = useTranslations("components.calendar.w14.filter");
  const fromId = useId();
  const toId = useId();
  const errorId = useId();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const options = [
    { value: ALL, label: t("tatCaNhanSu") },
    ...people.map((p) => ({ value: p.id, label: p.name, ...(p.isBot ? { group: t("nhomAgent") } : {}) })),
  ];
  const showPanel = open || rangeMessage !== null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2" data-calendar-filter>
      <div className={cn(ROW_SCROLL_CLASS, "gap-2")} data-calendar-filter-row>
        {scopes.length > 1 && (
          <div className="shrink-0" data-calendar-scope={scope}>
            <ScopeToggle scopes={scopes} value={scope} disabled={loading} onChange={onScope} />
          </div>
        )}
        <YearMonthFilter value={month} onChange={onMonth} today={today} />
        <div className="w-[176px] shrink-0">
          <CustomSelect
            value={pic ?? ALL}
            onChange={(value) => onPic(value === ALL ? null : value)}
            options={options}
            size="sm"
            aria-label={t("pic")}
          />
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={showPanel}
          aria-controls={panelId}
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
            customRange ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
          )}
          data-filter-options
          data-filter-custom={customRange ? "true" : undefined}
        >
          <SlidersHorizontal size={14} aria-hidden />
          {t("tuyChon")}
          <ChevronDown size={14} aria-hidden className={cn("transition-transform motion-reduce:transition-none", showPanel && "rotate-180")} />
        </button>
        {loading && (
          <span className="shrink-0 whitespace-nowrap text-[12px] text-slate-500" role="status" data-calendar-loading>
            {t("dangTai")}
          </span>
        )}
      </div>
      {showPanel && (
        <div id={panelId} className="mt-2 border-t border-slate-100 pt-2" data-filter-panel>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label htmlFor={fromId} className="inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-600">
              {t("tuNgay")}
              <input
                id={fromId}
                type="date"
                value={range.from}
                min={COMPANY_START_DATE}
                onChange={(e) => e.target.value && onRange({ ...range, from: clampStartDate(e.target.value) })}
                aria-invalid={rangeMessage ? true : undefined}
                aria-describedby={rangeMessage ? errorId : undefined}
                className={DATE_INPUT}
                data-filter-from
              />
            </label>
            <label htmlFor={toId} className="inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-600">
              {t("denNgay")}
              <input
                id={toId}
                type="date"
                value={range.to}
                min={COMPANY_START_DATE}
                onChange={(e) => e.target.value && onRange({ ...range, to: clampStartDate(e.target.value) })}
                aria-invalid={rangeMessage ? true : undefined}
                aria-describedby={rangeMessage ? errorId : undefined}
                className={DATE_INPUT}
                data-filter-to
              />
            </label>
          </div>
          {rangeMessage && (
            <p id={errorId} role="alert" className="mt-1.5 text-[12px] text-red-600">
              {rangeMessage}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function CalendarLegend({
  people,
  pic,
  colors,
  className,
}: {
  people: readonly CalendarW14Person[];
  pic: string | null;
  colors: PersonColors;
  className?: string;
}) {
  const t = useTranslations("components.calendar.w14.filter");
  return (
    <ul aria-label={t("chuThich")} className={cn(ROW_SCROLL_CLASS, "gap-1.5 text-[12px] text-slate-700", className)} data-calendar-legend>
      {people.map((person) => {
        const dim = pic !== null && pic !== person.id;
        return (
          <li
            key={person.id}
            className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2 py-0.5", dim && "opacity-40")}
            data-legend-person={person.id}
            data-legend-dim={dim ? "true" : undefined}
          >
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: personColor(colors, person.id).solid }} />
            {person.name}
          </li>
        );
      })}
      <li className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2 py-0.5" data-legend-google>
        <span
          aria-hidden
          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm text-[9px] font-bold text-white"
          style={{ backgroundColor: GOOGLE_COLOR.solid }}
        >
          G
        </span>
        {t("googleCalendar")}
      </li>
    </ul>
  );
}
