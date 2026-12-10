"use client";

import { useMemo, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { VN_WEEKDAY_LONG, VN_WEEKDAY_SHORT, dayOfWeek, formatDayMonth, formatMinuteRange, formatMinutes, type Ymd } from "@/lib/calendar-time";
import type { FreeDay, FreeSlot, FreeTime } from "@/lib/time-insight/free-time";
import type { MonthWeek } from "@/lib/time-insight/types";
import { formatWorkHours, sessionsOn, type WorkHours } from "@/lib/time-insight/work-hours";
import type { SlotRange } from "./use-slot-create";
import { fmtHours, fmtHoursShort, fmtPercent, share, weekLabel } from "./time-insight-format";
import { FOCUS, FormulaHint, Panel, Section } from "./time-insight-ui";
import { useTranslations } from "next-intl";

// Mục 3 — "Thời gian trống": tổng trống còn lại / cả tháng + theo tuần, lưới tháng (mỗi ngày tô đậm theo giờ trống — ngày đã
// qua mờ, ngày nghỉ gạch chéo), bấm 1 ngày → dải bận / trống trong ngày + danh sách khoảng trống ≥ 30 phút. Bấm 1 khoảng
// trống → form tạo sự kiện của Lịch (khi người xem xếp lịch cho người này được); không thì chỉ xem.

/** Thang 1 màu (xanh, nhạt → đậm) theo tỉ lệ trống / giờ làm của ngày. */
const FREE_RAMP = ["#e8f1fd", "#cde2fb", "#9ec5f4", "#6da7ec"] as const;
const BUSY_COLOR = "#94a3b8";
const FREE_COLOR = "#2a78d6";
const WEEK_HEADER = [1, 2, 3, 4, 5, 6, 0] as const;

function rampColor(ratio: number): string {
  if (ratio <= 0) return "#f8fafc";
  return FREE_RAMP[Math.min(FREE_RAMP.length - 1, Math.floor(ratio * FREE_RAMP.length))];
}

const dayTitle = (day: Ymd) => `${VN_WEEKDAY_LONG[dayOfWeek(day)]}, ${formatDayMonth(day)}`;

function Summary({ free, hours }: { free: FreeTime; hours: WorkHours }) {
  const pastUnlogged = free.pastCapacityMinutes - free.pastBusyMinutes;
  const items = [
    {
      key: "remaining",
      label: "Còn trống từ bây giờ",
      value: fmtHours(free.remainingFreeMinutes),
      sub: `/ ${fmtHours(free.remainingCapacityMinutes)} giờ làm còn lại của tháng`,
    },
    {
      key: "past",
      label: "Đã qua chưa có lịch",
      value: free.pastCapacityMinutes > 0 ? fmtHours(pastUnlogged) : "—",
      sub: free.pastCapacityMinutes > 0 ? `/ ${fmtHours(free.pastCapacityMinutes)} giờ làm đã qua` : "Chưa có ngày làm việc nào đã qua",
    },
    {
      key: "busy",
      label: "Giờ làm đã có lịch",
      value: fmtPercent(free.capacityMinutes > 0 ? share(free.busyWorkMinutes, free.capacityMinutes) : null),
      sub: `${fmtHours(free.busyWorkMinutes)} / ${fmtHours(free.capacityMinutes)} giờ làm của tháng`,
    },
  ];
  return (
    <div className="space-y-2">
      <ul aria-label="Tổng thời gian trống" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {items.map((item) => (
          <li key={item.key} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5" data-time-free={item.key}>
            <span className="text-[12px] font-medium text-slate-500">{item.label}</span>
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-[20px] font-semibold leading-tight tabular-nums text-slate-900">{item.value}</span>
              <span className="text-[12px] tabular-nums text-slate-500">{item.sub}</span>
            </p>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-center gap-1 text-[12px] text-slate-500">
        Giờ làm: {formatWorkHours(hours)} {hours.source === "config" ? "(theo cài đặt giờ làm việc công ty)" : "(mặc định)"}
        <FormulaHint title="Thời gian trống">
          <p>Chỉ tính trong giờ làm của công ty (bỏ nghỉ trưa, ngoài giờ, ngày nghỉ). Ngày đã qua trước khi người này bắt đầu dùng lịch không tính.</p>
          <p>Còn trống = khoảng giờ làm từ bây giờ tới hết tháng không có sự kiện nào (của người này + được mời, kể cả khối “Bận”; sự kiện chồng nhau được gộp), chỉ tính khoảng từ {free.minSlotMinutes} phút trở lên.</p>
          <p>Đã qua chưa có lịch = giờ làm của các ngày đã qua không có sự kiện nào. Giờ làm đã có lịch = phần giờ làm cả tháng (đã qua + đã xếp trước) có sự kiện.</p>
        </FormulaHint>
      </p>
    </div>
  );
}

function WeekStrip({ free, weeks }: { free: FreeTime; weeks: readonly MonthWeek[] }) {
  const tTimeInsightFormat = useTranslations("components.calendar.timeInsight.timeInsightFormat");
  return (
    <ul aria-label="Trống theo tuần" className="flex gap-2 overflow-x-auto pb-1">
      {weeks.map((week, i) => {
        const row = free.byWeek[i];
        const ratio = share(row?.freeMinutes ?? 0, row?.capacityMinutes ?? 0);
        return (
          <li key={week.key} className="min-w-[132px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2" data-time-free-week={week.key}>
            <span className="block truncate text-[11px] text-slate-500">{weekLabel(tTimeInsightFormat, week)}</span>
            <span className="text-[13px] font-semibold tabular-nums text-slate-900">{fmtHours(row?.freeMinutes ?? 0)}</span>
            <span className="text-[11px] tabular-nums text-slate-500"> / {fmtHours(row?.capacityMinutes ?? 0)}</span>
            <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full origin-left rounded-full" style={{ transform: `scaleX(${ratio})`, backgroundColor: FREE_COLOR }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

interface MonthGridProps {
  days: readonly FreeDay[];
  selected: Ymd | null;
  onSelect: (day: Ymd) => void;
}

function DayCell({ day, selected, onSelect }: { day: FreeDay; selected: boolean; onSelect: (day: Ymd) => void }) {
  const ratio = share(day.freeMinutes, day.capacityMinutes);
  const label = day.working
    ? `${dayTitle(day.day)}: trống ${fmtHours(day.freeMinutes)} / ${fmtHours(day.capacityMinutes)}${day.past ? " (đã qua)" : ""}${day.isToday ? " (hôm nay)" : ""}`
    : `${dayTitle(day.day)}: ngày nghỉ`;
  const base = `relative flex h-14 min-w-0 flex-col items-start justify-between rounded-md px-1.5 py-1 text-left transition-[box-shadow,transform] sm:h-16 sm:px-2 ${FOCUS}`;
  const ring = selected ? "ring-2 ring-slate-900" : day.isToday ? "ring-2 ring-blue-600" : "ring-1 ring-inset ring-slate-200";
  if (day.untracked) {
    return (
      <button type="button" onClick={() => onSelect(day.day)} aria-label={`${dayTitle(day.day)}: chưa dùng lịch`} aria-pressed={selected} data-time-day={day.day} className={`${base} ${ring} bg-slate-50 text-slate-400`}>
        <span className="text-[12px] font-medium tabular-nums">{Number(day.day.slice(8))}</span>
        <span className="hidden text-[10px] sm:block">Chưa dùng lịch</span>
      </button>
    );
  }
  if (!day.working) {
    return (
      <button type="button" onClick={() => onSelect(day.day)} aria-label={label} aria-pressed={selected} data-time-day={day.day} className={`${base} ${ring} bg-[repeating-linear-gradient(135deg,#f8fafc_0_6px,#f1f5f9_6px_12px)] text-slate-400`}>
        <span className="text-[12px] font-medium tabular-nums">{Number(day.day.slice(8))}</span>
        <span className="hidden text-[10px] sm:block">Nghỉ</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onSelect(day.day)}
      aria-label={label}
      aria-pressed={selected}
      data-time-day={day.day}
      className={`${base} ${ring} hover:-translate-y-px hover:shadow-sm motion-reduce:hover:translate-y-0 ${day.past ? "opacity-55" : ""}`}
      style={{ backgroundColor: rampColor(ratio) }}
    >
      <span aria-hidden className={`text-[12px] tabular-nums ${day.isToday ? "font-bold text-blue-800" : "font-medium text-slate-700"}`}>{Number(day.day.slice(8))}</span>
      <span aria-hidden className="text-[11px] font-semibold tabular-nums text-slate-900 sm:text-[12px]">
        {day.freeMinutes > 0 ? (
          <>
            <span className="sm:hidden">{fmtHoursShort(day.freeMinutes)}</span>
            <span className="hidden sm:inline">{fmtHours(day.freeMinutes)}</span>
          </>
        ) : (
          "—"
        )}
      </span>
    </button>
  );
}

function MonthGrid({ days, selected, onSelect }: MonthGridProps) {
  const lead = days.length ? (dayOfWeek(days[0].day) + 6) % 7 : 0;
  return (
    <div className="min-w-0">
      <div aria-hidden className="mb-1 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-500">
        {WEEK_HEADER.map((d) => (
          <span key={d}>{VN_WEEKDAY_SHORT[d]}</span>
        ))}
      </div>
      <div role="group" aria-label="Giờ trống theo ngày" className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} aria-hidden />
        ))}
        {days.map((day) => (
          <DayCell key={day.day} day={day} selected={day.day === selected} onSelect={onSelect} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          Ít trống
          {FREE_RAMP.map((c) => (
            <span key={c} aria-hidden className="h-2.5 w-4 rounded-sm ring-1 ring-inset ring-slate-200" style={{ backgroundColor: c }} />
          ))}
          Nhiều trống
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-4 rounded-sm bg-[#cde2fb] opacity-55 ring-1 ring-inset ring-slate-200" /> Đã qua
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-4 rounded-sm bg-[repeating-linear-gradient(135deg,#f8fafc_0_3px,#e2e8f0_3px_6px)] ring-1 ring-inset ring-slate-200" /> Ngày nghỉ
        </span>
      </div>
    </div>
  );
}

/** Dải bận / trống trong ngày (chỉ để nhìn — số liệu đầy đủ ở danh sách khoảng trống bên dưới). */
function DayTimeline({ day, hours }: { day: FreeDay; hours: WorkHours }) {
  const sessions = sessionsOn(hours, day.day);
  const first = sessions[0]?.startMin ?? 8 * 60;
  const last = sessions[sessions.length - 1]?.endMin ?? 18 * 60;
  const start = Math.floor(Math.min(first, ...day.busy.filter((b) => b.endMin > first - 120).map((b) => Math.max(b.startMin, first - 120))) / 60) * 60;
  const end = Math.ceil(Math.max(last, ...day.busy.filter((b) => b.startMin < last + 120).map((b) => Math.min(b.endMin, last + 120))) / 60) * 60;
  const span = Math.max(60, end - start);
  const pos = (m: number) => `${((Math.min(Math.max(m, start), end) - start) / span) * 100}%`;
  const width = (a: number, b: number) => `${((Math.min(b, end) - Math.max(a, start)) / span) * 100}%`;
  const ticks = Array.from({ length: Math.floor(span / 120) + 1 }, (_, i) => start + i * 120).filter((m) => m <= end);
  return (
    <div aria-hidden className="pt-1">
      <div className="relative h-7 overflow-hidden rounded-md bg-slate-100">
        {sessions.map((s) => (
          <span key={s.startMin} className="absolute inset-y-0 bg-white ring-1 ring-inset ring-slate-200" style={{ left: pos(s.startMin), width: width(s.startMin, s.endMin) }} />
        ))}
        {day.slots.map((s) => (
          <span key={`f-${s.startMin}`} className="absolute inset-y-1 rounded-sm" style={{ left: pos(s.startMin), width: width(s.startMin, s.endMin), backgroundColor: FREE_COLOR, opacity: s.past ? 0.35 : 0.85 }} />
        ))}
        {day.busy
          .filter((b) => b.endMin > start && b.startMin < end)
          .map((b) => (
            <span key={`b-${b.startMin}`} className="absolute inset-y-1 rounded-sm border-x-2 border-white" style={{ left: pos(b.startMin), width: width(b.startMin, b.endMin), backgroundColor: BUSY_COLOR }} />
          ))}
      </div>
      <div className="relative mt-1 h-3.5 text-[10px] tabular-nums text-slate-500">
        {ticks.map((m) => (
          <span key={m} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: pos(m) }}>
            {formatMinutes(m)}
          </span>
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-3 rounded-sm" style={{ backgroundColor: BUSY_COLOR }} /> Có sự kiện</span>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-3 rounded-sm" style={{ backgroundColor: FREE_COLOR, opacity: 0.85 }} /> Trống ≥ 30 phút</span>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-3 rounded-sm bg-white ring-1 ring-inset ring-slate-200" /> Giờ làm</span>
      </div>
    </div>
  );
}

function SlotItem({ day, slot, canSchedule, onCreate }: { day: Ymd; slot: FreeSlot; canSchedule: boolean; onCreate: (slot: SlotRange) => void }) {
  const text = (
    <>
      <span className="font-semibold tabular-nums text-slate-900">{formatMinuteRange(slot.startMin, slot.endMin)}</span>
      <span className="tabular-nums text-slate-500">{fmtHours(slot.endMin - slot.startMin)}</span>
      {slot.past && <span className="text-[11px] text-slate-500">· đã qua</span>}
    </>
  );
  if (!canSchedule) {
    return (
      <li className={`flex items-center gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-[12px] ${slot.past ? "opacity-60" : ""}`} data-time-slot={`${day}:${slot.startMin}`}>
        {text}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={() => onCreate({ day, startMin: slot.startMin, endMin: slot.endMin })}
        data-time-slot={`${day}:${slot.startMin}`}
        aria-label={`Tạo sự kiện ${dayTitle(day)} ${formatMinuteRange(slot.startMin, slot.endMin)}`}
        className={`group flex w-full items-center gap-2 rounded-md border border-blue-200 bg-blue-50/40 px-2.5 py-1.5 text-left text-[12px] transition-colors hover:border-blue-400 hover:bg-blue-50 active:bg-blue-100 ${FOCUS} ${slot.past ? "opacity-60" : ""}`}
      >
        {text}
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 opacity-80 group-hover:opacity-100">
          <CalendarPlus size={13} aria-hidden /> Tạo sự kiện
        </span>
      </button>
    </li>
  );
}

function DayDetail({ day, hours, canSchedule, onCreate }: { day: FreeDay; hours: WorkHours; canSchedule: boolean; onCreate: (slot: SlotRange) => void }) {
  return (
    <Panel title={dayTitle(day.day)} data-time-day-detail={day.day}>
      {day.untracked ? (
        <p className="text-[12px] text-slate-500">Ngày này người này chưa dùng lịch — không tính giờ làm / giờ trống.</p>
      ) : !day.working ? (
        <p className="text-[12px] text-slate-500">Ngày nghỉ — không tính giờ trống.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-[12px] text-slate-600">
            Trống <span className="font-semibold tabular-nums text-slate-900">{fmtHours(day.freeMinutes)}</span> / {fmtHours(day.capacityMinutes)} giờ làm ·
            có sự kiện {fmtHours(day.busyMinutes)}
            {day.past && " · ngày đã qua"}
          </p>
          <DayTimeline day={day} hours={hours} />
          {day.slots.length === 0 ? (
            <p className="text-[12px] text-slate-500">Không còn khoảng trống từ 30 phút trong giờ làm.</p>
          ) : (
            <ul aria-label={`Khoảng trống ${dayTitle(day.day)}`} className="space-y-1.5">
              {day.slots.map((slot) => (
                <SlotItem key={slot.startMin} day={day.day} slot={slot} canSchedule={canSchedule} onCreate={onCreate} />
              ))}
            </ul>
          )}
          {!canSchedule && <p className="text-[11px] text-slate-500">Bạn chỉ xem được lịch này — không xếp lịch hộ được.</p>}
        </div>
      )}
    </Panel>
  );
}

/** Ngày mặc định: hôm nay (nếu trong tháng), không thì ngày làm việc đầu tiên còn trống / ngày đầu tháng. */
function defaultDay(days: readonly FreeDay[]): Ymd | null {
  return (days.find((d) => d.isToday) ?? days.find((d) => d.working && !d.past && d.freeMinutes > 0) ?? days.find((d) => d.working && !d.untracked) ?? days[0])?.day ?? null;
}

interface FreeTimeSectionProps {
  free: FreeTime;
  hours: WorkHours;
  weeks: readonly MonthWeek[];
  canSchedule: boolean;
  onCreate: (slot: SlotRange) => void;
}

export function FreeTimeSection({ free, hours, weeks, canSchedule, onCreate }: FreeTimeSectionProps) {
  const [picked, setPicked] = useState<Ymd | null>(null);
  const fallback = useMemo(() => defaultDay(free.days), [free.days]);
  const selectedDay = free.days.find((d) => d.day === picked) ?? free.days.find((d) => d.day === fallback) ?? null;
  return (
    <Section title="Thời gian trống" description="Khoảng trống trong giờ làm — ngày đã qua hiện mờ, từ hôm nay trở đi là thời gian còn xếp được" id="time-free">
      <Summary free={free} hours={hours} />
      <WeekStrip free={free} weeks={weeks} />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Theo ngày" data-time-panel="month-grid">
          <MonthGrid days={free.days} selected={selectedDay?.day ?? null} onSelect={setPicked} />
        </Panel>
        {selectedDay && <DayDetail day={selectedDay} hours={hours} canSchedule={canSchedule} onCreate={onCreate} />}
      </div>
    </Section>
  );
}
