"use client";

import type { MouseEvent, ReactNode } from "react";
import { CalendarDays, LoaderCircle, Plus, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";
import { dayOfWeek, formatDayMonth, weekdayShort, type Ymd } from "@/lib/calendar-time";
import { formatLongDate } from "@/lib/calendar-month";
import { isClosedStatus, STATUS_DOT } from "@/lib/work-item-status";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isOverdueEntry, monthGrid, planRange, rangeDays, type PlanView } from "@/lib/my-work-plan-model";
import type { GoogleDayEvent, GoogleView } from "@/lib/my-work-google-model";
import { entryKey } from "./my-work-cards-model";
import type { MeetingDayItem } from "@/lib/meetings/meeting-model";
import { MeetingChip } from "@/components/meetings/meeting-chip";

// OGS-350 — chế độ Lịch của trang Công việc V3 (máy tính) theo mục "LỊCH + GOOGLE CALENDAR" của Mockup My Task Studio:
//  - Ô ngày (.daycard): chip họp Google (nền #e4eef8, chữ #245784, "10:00–11:00 · tên") xếp TRƯỚC chip việc (nền #e9f2e8, tên việc + PIC).
//    Bấm chip Google → mở sự kiện trên Google (tab mới); bấm chip việc → chi tiết việc.
//  - Bấm chỗ trống trong ô ngày (Ngày / Tuần / Tháng) → form Tạo việc điền sẵn Ngày làm = ngày đó. Bàn phím: nút "+" ở đầu ô.
//  - Ngày: 1 ô lớn · Tuần: 7 cột T2 → CN · Tháng: lưới 7 cột, mỗi ô tối đa MONTH_MAX chip, còn lại "+N" (bấm → chế độ Ngày của ngày đó).
//  - Khối "Lịch ngày đã chọn" của cột trái (SelectedDayAgenda): giờ + tên từng họp Google của ngày đang chọn + "Xem lịch". Ở chế độ Lịch,
//    bấm ngày trên lịch nhỏ chỉ đổi ngày của khối này (không chuyển sang Ngày); "Xem lịch" mới mở Lịch · Ngày.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40";
const GOOGLE_CHIP = "bg-[#e4eef8] text-[#245784]";
const TASK_CHIP = "bg-[#e9f2e8]";
const MONTH_MAX = 4;

/** Chữ giờ của 1 họp trong ngày: "10:00–11:00" · "Cả ngày" · "Từ 10:00" · "Đến 11:00". */
export function useGoogleTimeLabel(): (e: GoogleDayEvent) => string {
  const t = useTranslations("components.myTasks.workV3.calendar");
  return (e) => {
    if (e.allDay) return t("caNgay");
    if (e.part === "start" && e.time) return t("tuGio", { time: e.time });
    if (e.part === "end") return e.endTime ? t("denGio", { time: e.endTime }) : t("caNgay");
    return e.endTime ? `${e.time}–${e.endTime}` : (e.time ?? t("caNgay"));
  };
}

export function GoogleEventChip({ event, className }: { event: GoogleDayEvent; className?: string }) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  const timeLabel = useGoogleTimeLabel();
  const text = `${timeLabel(event)} · ${event.title}`;
  const cls = cn("block w-full min-w-0 truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium leading-4", GOOGLE_CHIP, className);
  if (!event.link) {
    return (
      <span className={cls} title={text} data-google-chip>
        {text}
      </span>
    );
  }
  return (
    <a
      href={event.link}
      target="_blank"
      rel="noopener noreferrer"
      title={text}
      aria-label={t("moSuKien", { title: text })}
      className={cn(cls, "hover:brightness-95", FOCUS_RING)}
      data-google-chip
    >
      {text}
    </a>
  );
}

/**
 * Chip việc — tên việc được ưu tiên chỗ (UI/UX OGS-350): Tuần / Tháng (`compact`) tên tối đa 2 dòng, PIC 1 dòng nhỏ bên dưới (dài thì
 * cắt "…"); Ngày 1 dòng, PIC tối đa 40% bề ngang. Tên + PIC đầy đủ ở tooltip.
 */
function TaskChip({ entry, now, onOpen, compact = false }: { entry: MyWorkEntry; now: Date; onOpen: (entry: MyWorkEntry) => void; compact?: boolean }) {
  const t = useTranslations("components.myTasks.workV3");
  const closed = isClosedStatus(entry.status);
  const overdue = isOverdueEntry(entry, now);
  const pic = entry.assignee?.name ?? t("chuaGiao");
  const titleCls = cn("min-w-0 font-medium", closed ? "text-slate-400 line-through" : overdue ? "text-red-700" : "text-slate-800");
  const dot = <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", compact && "mt-[5px]", STATUS_DOT[entry.status])} />;
  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      aria-haspopup="dialog"
      title={`${entry.title} · ${pic}`}
      className={cn(
        "w-full min-w-0 rounded-md px-1.5 py-0.5 text-left text-[11px] leading-4 hover:brightness-95",
        compact ? "block" : "flex items-center gap-1",
        TASK_CHIP,
        overdue && "ring-1 ring-inset ring-red-300",
        FOCUS_RING,
      )}
      data-task-chip={entry.kind}
      data-task-id={entry.id}
    >
      {compact ? (
        <>
          <span className="flex min-w-0 items-start gap-1">
            {dot}
            <span className={cn(titleCls, "line-clamp-2 break-words")}>{entry.title}</span>
          </span>
          <span className="block truncate pl-2.5 text-[10px] leading-[14px] text-slate-500" data-task-chip-pic>
            {pic}
          </span>
        </>
      ) : (
        <>
          {dot}
          <span className={cn(titleCls, "flex-1 truncate")}>{entry.title}</span>
          <span className="max-w-[40%] shrink-0 truncate text-slate-500" data-task-chip-pic>
            · {pic}
          </span>
        </>
      )}
    </button>
  );
}

/** Bấm vào chỗ trống của ô (không trúng chip / nút) → tạo việc ngày đó. */
function emptyClick(day: Ymd, onCreate: (day: Ymd) => void) {
  return (e: MouseEvent<HTMLElement>) => {
    // Chip Google (kể cả chip không có link) / chip việc / nút "+N" không mở form.
    if ((e.target as HTMLElement).closest("a,button,input,label,[data-google-chip]")) return;
    onCreate(day);
  };
}

function CreateButton({ day, onCreate, className }: { day: Ymd; onCreate: (day: Ymd) => void; className?: string }) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  const locale = useAppLocale();
  const label = t("taoViecNgay", { date: formatDayMonth(day, locale) });
  return (
    <button
      type="button"
      onClick={() => onCreate(day)}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 opacity-0 transition-opacity hover:bg-white hover:text-os-primary focus-visible:opacity-100 group-hover:opacity-100",
        FOCUS_RING,
        className,
      )}
      data-day-create
    >
      <Plus size={14} aria-hidden />
    </button>
  );
}

interface GridProps {
  view: PlanView;
  anchor: Ymd;
  today: Ymd;
  now: Date;
  tasks: ReadonlyMap<Ymd, MyWorkEntry[]>;
  google: ReadonlyMap<Ymd, readonly GoogleDayEvent[]>;
  /** OGS-371: cuộc họp Ogs OS của người xem theo ngày (chip Họp, đứng trước họp Google). */
  meetings: ReadonlyMap<Ymd, readonly MeetingDayItem[]>;
  onOpenMeeting: (id: string) => void;
  /** Dòng trạng thái Google trên lưới (đang tải / lỗi) — null = không có. */
  note?: ReactNode;
  onOpen: (entry: MyWorkEntry) => void;
  onCreate: (day: Ymd) => void;
  onPickDay: (day: Ymd) => void;
}

/** Chế độ Lịch V3: Ngày / Tuần / Tháng. */
export function WorkCalendar(props: GridProps) {
  return (
    <div className="space-y-2" data-work-calendar={props.view}>
      {props.note}
      {props.view === "month" ? <MonthGrid {...props} /> : props.view === "week" ? <WeekGrid {...props} /> : <DayCard {...props} />}
    </div>
  );
}

function DayCard({ anchor, today, now, tasks, google, meetings, onOpen, onOpenMeeting, onCreate }: GridProps) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  const locale = useAppLocale();
  const events = google.get(anchor) ?? [];
  const items = tasks.get(anchor) ?? [];
  const dayMeetings = meetings.get(anchor) ?? [];
  const empty = events.length === 0 && items.length === 0 && dayMeetings.length === 0;
  return (
    <section
      aria-label={t("ngayAria", { date: formatLongDate(anchor, locale), google: events.length, tasks: items.length })}
      onClick={emptyClick(anchor, onCreate)}
      className={cn(
        "group flex min-h-[320px] cursor-pointer flex-col gap-1.5 rounded-xl border p-3 transition-colors hover:border-os-primary/40",
        anchor === today ? "border-blue-300 bg-blue-50/40" : "border-slate-200 bg-white",
      )}
      data-work-daycard={anchor}
    >
      <header className="mb-1 flex items-center justify-between gap-2">
        <span className={cn("text-[13px] font-semibold", anchor === today ? "text-blue-700" : "text-slate-800")}>{formatLongDate(anchor, locale)}</span>
        <CreateButton day={anchor} onCreate={onCreate} className="opacity-100" />
      </header>
      {dayMeetings.map((m) => (
        <MeetingChip key={m.key} meeting={m} onOpen={onOpenMeeting} className="py-1 text-[12px]" />
      ))}
      {events.map((e) => (
        <GoogleEventChip key={e.key} event={e} className="py-1 text-[12px]" />
      ))}
      {items.map((entry) => (
        <TaskChip key={entryKey(entry)} entry={entry} now={now} onOpen={onOpen} />
      ))}
      {empty && <p className="m-auto text-[12px] text-slate-400">{t("trongNgay")}</p>}
    </section>
  );
}

function WeekGrid({ anchor, today, now, tasks, google, meetings, onOpen, onOpenMeeting, onCreate }: GridProps) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  const locale = useAppLocale();
  const days = rangeDays(planRange("week", anchor));
  return (
    <div className="overflow-x-auto" data-work-week>
      <div role="list" aria-label={t("luoiTuan")} className="grid min-w-[700px] grid-cols-7 gap-1.5">
        {days.map((day) => {
          const events = google.get(day) ?? [];
          const items = tasks.get(day) ?? [];
          const dayMeetings = meetings.get(day) ?? [];
          const isToday = day === today;
          const label = `${weekdayShort(dayOfWeek(day), locale)} ${formatDayMonth(day, locale)}`;
          return (
            <section
              role="listitem"
              key={day}
              aria-label={t("ngayAria", { date: label, google: events.length, tasks: items.length })}
              onClick={emptyClick(day, onCreate)}
              className={cn(
                "group flex min-h-[240px] min-w-0 cursor-pointer flex-col gap-1 rounded-xl border p-1.5 transition-colors hover:border-os-primary/40",
                isToday ? "border-blue-300 bg-blue-50/40" : "border-slate-200 bg-white",
              )}
              data-work-daycard={day}
            >
              <header className="mb-1 flex items-center justify-between gap-1 px-0.5">
                <span className={cn("min-w-0 truncate whitespace-nowrap text-[12px] font-semibold tabular-nums", isToday ? "text-blue-700" : "text-slate-700")} title={label}>
                  {label}
                </span>
                <CreateButton day={day} onCreate={onCreate} />
              </header>
              {dayMeetings.map((m) => (
                // OGS-413: cột Tuần hẹp → tên cuộc họp dòng đầu (rút gọn …), giờ dòng dưới.
                <MeetingChip key={m.key} meeting={m} onOpen={onOpenMeeting} variant="week" />
              ))}
              {events.map((e) => (
                <GoogleEventChip key={e.key} event={e} />
              ))}
              {items.map((entry) => (
                <TaskChip key={entryKey(entry)} entry={entry} now={now} onOpen={onOpen} compact />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function MonthGrid({ anchor, today, now, tasks, google, meetings, onOpen, onOpenMeeting, onCreate, onPickDay }: GridProps) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  const locale = useAppLocale();
  const days = monthGrid(anchor);
  const month = anchor.slice(0, 7);
  return (
    <div className="overflow-x-auto" data-work-month>
      <div className="min-w-[700px]">
        <div className="grid grid-cols-7 gap-1 pb-1" aria-hidden>
          {days.slice(0, 7).map((day) => (
            <span key={day} className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {weekdayShort(dayOfWeek(day), locale)}
            </span>
          ))}
        </div>
        <div role="list" aria-label={t("luoiThang")} className="grid grid-cols-7 gap-1">
          {days.map((day) => {
            const inMonth = day.slice(0, 7) === month;
            if (!inMonth) return <div key={day} aria-hidden className="min-h-[112px] rounded-lg" />;
            const events = google.get(day) ?? [];
            const items = tasks.get(day) ?? [];
            const dayMeetings = meetings.get(day) ?? [];
            const total = dayMeetings.length + events.length + items.length;
            const shownMeetings = dayMeetings.slice(0, MONTH_MAX);
            const shownEvents = events.slice(0, Math.max(0, MONTH_MAX - shownMeetings.length));
            const shownItems = items.slice(0, Math.max(0, MONTH_MAX - shownMeetings.length - shownEvents.length));
            const more = total - shownMeetings.length - shownEvents.length - shownItems.length;
            const isToday = day === today;
            return (
              <section
                role="listitem"
                key={day}
                aria-label={t("ngayAria", { date: formatLongDate(day, locale), google: events.length, tasks: items.length })}
                onClick={emptyClick(day, onCreate)}
                className={cn(
                  "group flex min-h-[112px] min-w-0 cursor-pointer flex-col gap-0.5 rounded-lg border p-1 transition-colors hover:border-os-primary/40",
                  isToday ? "border-blue-300 bg-blue-50/50" : "border-slate-200 bg-white",
                )}
                data-work-daycard={day}
              >
                <header className="flex items-center justify-between gap-1">
                  <span className={cn("px-0.5 text-[12px] font-semibold tabular-nums", isToday ? "text-blue-700" : "text-slate-700")}>{Number(day.slice(8, 10))}</span>
                  <CreateButton day={day} onCreate={onCreate} className="h-5 w-5" />
                </header>
                {shownMeetings.map((m) => (
                  <MeetingChip key={m.key} meeting={m} onOpen={onOpenMeeting} />
                ))}
                {shownEvents.map((e) => (
                  <GoogleEventChip key={e.key} event={e} />
                ))}
                {shownItems.map((entry) => (
                  <TaskChip key={entryKey(entry)} entry={entry} now={now} onOpen={onOpen} compact />
                ))}
                {more > 0 && (
                  <button
                    type="button"
                    onClick={() => onPickDay(day)}
                    className={cn("self-start rounded px-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100", FOCUS_RING)}
                    title={t("xemCaNgay", { date: formatDayMonth(day, locale) })}
                    data-day-more
                  >
                    {t("themN", { count: more })}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Dòng trạng thái Google trên lưới: đang tải · lỗi đọc (việc OS vẫn hiện). Chưa kết nối → nhắc ở khối "Lịch ngày đã chọn". */
export function GoogleGridNote({ view, onRetry }: { view: GoogleView; onRetry: () => void }) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  if (view.status === "loading") {
    return (
      <p className="flex items-center gap-1.5 text-[12px] text-slate-500" aria-live="polite" data-google-note="loading">
        <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
        {t("dangTaiGoogle")}
      </p>
    );
  }
  const error = view.status === "error" ? view.message : view.status === "ok" ? view.error : null;
  if (!error) return null;
  return (
    <p role="alert" title={error} className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[12px] text-amber-800" data-google-note="error">
      <span className="min-w-0 truncate">{t("loiGoogle")}</span>
      <button type="button" onClick={onRetry} className="inline-flex shrink-0 items-center gap-1 font-semibold underline-offset-2 hover:underline">
        <RefreshCw size={12} aria-hidden />
        {t("thuLai")}
      </button>
    </p>
  );
}

/** Khối "Lịch ngày đã chọn" (cột trái): họp Google của ngày đang chọn + "Xem lịch" (chế độ Lịch Ngày của ngày đó). */
export function SelectedDayAgenda({
  day,
  view,
  events,
  meetings,
  onOpenMeeting,
  connecting,
  onConnect,
  onRetry,
  onOpenCalendar,
}: {
  day: Ymd;
  view: GoogleView;
  events: readonly GoogleDayEvent[];
  /** OGS-371: cuộc họp Ogs OS của ngày đang chọn — hiện trên phần họp Google (không cộng vào số việc). */
  meetings: readonly MeetingDayItem[];
  onOpenMeeting: (id: string) => void;
  connecting: boolean;
  onConnect: () => void;
  onRetry: () => void;
  onOpenCalendar: () => void;
}) {
  const t = useTranslations("components.myTasks.workV3.calendar");
  const locale = useAppLocale();
  const timeLabel = useGoogleTimeLabel();
  let body: ReactNode;
  if (view.status === "loading") {
    body = (
      <div className="space-y-2" aria-busy="true" data-agenda="loading">
        <span className="sr-only">{t("dangTaiGoogle")}</span>
        {[0, 1].map((i) => (
          <div key={i} aria-hidden className="h-9 animate-pulse rounded-lg bg-slate-100" />
        ))}
      </div>
    );
  } else if (view.status === "disconnected" || view.status === "reconnect") {
    body = (
      <div className="space-y-2" data-agenda={view.status}>
        <p className="text-[12px] leading-relaxed text-slate-600">{view.status === "reconnect" ? t("nhacKetNoiLai") : t("nhacKetNoi")}</p>
        <button
          type="button"
          onClick={onConnect}
          disabled={connecting}
          className={cn(
            "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-os-primary px-3 text-[12px] font-semibold text-white hover:bg-os-primary-hover disabled:opacity-60",
            FOCUS_RING,
          )}
          data-google-connect
        >
          {connecting && <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />}
          {view.status === "reconnect" ? t("ketNoiLai") : t("ketNoi")}
        </button>
      </div>
    );
  } else if (view.status === "not-configured") {
    // Máy chủ chưa bật Google — nói rõ để không hiểu nhầm là "không có họp" (như W14).
    body = (
      <p className="text-[12px] leading-relaxed text-slate-500" data-agenda="not-configured">
        {t("chuaBatGoogle")}
      </p>
    );
  } else if (view.status === "error") {
    body = (
      <p role="alert" className="text-[12px] text-amber-800" data-agenda="error">
        {t("loiGoogle")}{" "}
        <button type="button" onClick={onRetry} className="font-semibold underline-offset-2 hover:underline">
          {t("thuLai")}
        </button>
      </p>
    );
  } else if (events.length === 0) {
    body = (
      <p className="text-[12px] text-slate-500" data-agenda="empty">
        {t("khongCoSuKien")}
      </p>
    );
  } else {
    body = (
      <ul className="space-y-1.5" data-agenda="list">
        {events.map((e) => {
          const inner = (
            <>
              <small className="block text-[11px] font-semibold tabular-nums opacity-80">{timeLabel(e)}</small>
              <b className="block truncate text-[12px] font-semibold">{e.title}</b>
            </>
          );
          const cls = cn("block rounded-lg px-2.5 py-1.5", GOOGLE_CHIP);
          return (
            <li key={e.key}>
              {e.link ? (
                <a href={e.link} target="_blank" rel="noopener noreferrer" title={e.title} aria-label={t("moSuKien", { title: `${timeLabel(e)} · ${e.title}` })} className={cn(cls, "hover:brightness-95", FOCUS_RING)} data-agenda-event>
                  {inner}
                </a>
              ) : (
                <div className={cls} title={e.title} data-agenda-event>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <section aria-label={t("lichNgayChon")} className="rounded-xl border border-slate-200/70 bg-white p-3" data-selected-day-agenda={day}>
      <header className="mb-2">
        <p className="text-[13px] font-semibold text-slate-800">{t("lichNgayChon")}</p>
        <p className="text-[11px] text-slate-500">{formatLongDate(day, locale)}</p>
      </header>
      {view.status === "ok" && view.meetingReconnect && (
        <p className="mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-amber-900" data-agenda-meeting-reconnect>
          {t("canKetNoiLaiOgs")}{" "}
          <button type="button" onClick={onConnect} disabled={connecting} className="font-semibold underline-offset-2 hover:underline disabled:opacity-60">
            {t("ketNoiLai")}
          </button>
        </p>
      )}
      {meetings.length > 0 && (
        <div className="mb-2.5 space-y-1.5" data-agenda-meetings>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("lichHop")}</p>
          <ul className="space-y-1.5">
            {meetings.map((m) => (
              <li key={m.key}>
                <MeetingChip meeting={m} onOpen={onOpenMeeting} variant="agenda" />
              </li>
            ))}
          </ul>
        </div>
      )}
      {body}
      {view.status === "ok" && view.error && events.length > 0 && <p className="mt-2 text-[11px] text-amber-700">{t("loiMotPhan")}</p>}
      <button
        type="button"
        onClick={onOpenCalendar}
        className={cn(
          "mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-[12px] font-semibold text-slate-700 hover:bg-slate-50",
          FOCUS_RING,
        )}
        data-agenda-open-calendar
      >
        <CalendarDays size={13} aria-hidden />
        {t("xemLich")}
      </button>
    </section>
  );
}
