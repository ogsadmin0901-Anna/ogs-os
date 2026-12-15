"use client";

import type { ReactNode } from "react";
import type { AppLocale } from "@/i18n/locale";
import Link from "next/link";
import { Bell, CalendarClock, CalendarDays } from "lucide-react";
import { formatDayMonth, formatMinutes, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkSide } from "@/lib/my-work-types";
import { isAbsoluteUrl } from "@/lib/utils";
import { deadlineText } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import type { MyTasksLoad } from "./my-tasks-header";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Cột phải của tab My Tasks (OGS-56): Lịch hôm nay (Calendar của tôi) · Hạn 7 ngày tới (từ danh sách việc đang xem) · Thông báo mới
// (chưa đọc — nguồn của chuông). Khối rỗng → 1 câu hướng dẫn; khối lỗi → câu báo lỗi riêng khối đó.

const UPCOMING_LIMIT = 8;
const LINK_CLASS = "rounded font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

function Block({ title, icon, action, children }: { title: string; icon: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        {icon}
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800">{title}</h2>
        {action && <span className="shrink-0 text-[12px]">{action}</span>}
      </div>
      <div className="px-4 py-2.5">{children}</div>
    </section>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="py-1 text-[12px] leading-relaxed text-slate-500">{children}</p>;
const Failed = ({ what }: { what: string }) => {
  const t = useTranslations("components.myTasks.myTasksSide");
  return (
  <p role="alert" className="py-1 text-[12px] text-red-600">
    {t("khongTaiDuocHayTai", { what })}
  </p>
);
};

const hm = (iso: string) => formatMinutes(vnMinuteOfDay(new Date(iso)));

function TodayEvents({ events, today }: { events: MyWorkSide["events"]; today: Ymd }) {
  const t = useTranslations("components.myTasks.myTasksSide");
  const calendarLink = (
    <Link href={`/calendar?date=${today}`} className={LINK_CLASS}>
      {t("moLich")}
    </Link>
  );
  return (
    <Block title={t("lichHomNay")} icon={<CalendarDays size={14} aria-hidden className="text-blue-500" />} action={calendarLink}>
      {events === null ? (
        <Failed what={t("lichHomNay2")} />
      ) : events.length === 0 ? (
        <Hint>{t("homNayBanChuaCo")}</Hint>
      ) : (
        <ul className="space-y-1.5">
          {events.map((event) => (
            <li key={event.id} className="flex min-w-0 items-baseline gap-2 text-[12px]">
              <span className="w-[76px] shrink-0 tabular-nums text-slate-500">
                {vnYmd(new Date(event.startAt)) === today ? hm(event.startAt) : t("tuHomQua")}–{hm(event.endAt)}
              </span>
              <span className="min-w-0 truncate text-slate-800" title={event.title}>
                {event.title}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function UpcomingDeadlines({ entries, today, onOpen }: { entries: readonly MyWorkEntry[]; today: Ymd; onOpen: (entry: MyWorkEntry) => void }) {
  const locale = useAppLocale();
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  const t = useTranslations("components.myTasks.myTasksSide");
  const shown = entries.slice(0, UPCOMING_LIMIT);
  return (
    <Block title={t("hanTrong7NgayToi")} icon={<CalendarClock size={14} aria-hidden className="text-amber-600" />}>
      {entries.length === 0 ? (
        <Hint>{t("khongCoViecNaoDen")}</Hint>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((entry) => (
            <li key={entryKey(entry)} className="flex min-w-0 items-baseline gap-2 text-[12px]">
              <span className={`w-[96px] shrink-0 tabular-nums ${entry.deadline === today ? "font-semibold text-amber-700" : "text-slate-500"}`}>
                {entry.deadline ? deadlineText(tMyWorkFormat, entry.deadline, today, locale, entry.deadlineTime) : ""}
              </span>
              <button
                type="button"
                onClick={() => onOpen(entry)}
                aria-haspopup="dialog"
                title={entry.title}
                className="min-w-0 truncate rounded text-left text-slate-800 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              >
                {entry.title}
              </button>
            </li>
          ))}
          {entries.length > shown.length && <li className="text-[12px] text-slate-500">{t("vaViecKhac", { value: entries.length - shown.length })}</li>}
        </ul>
      )}
    </Block>
  );
}

function noticeTime(iso: string, today: Ymd, locale: AppLocale): string {
  const instant = new Date(iso);
  const day = vnYmd(instant);
  return day === today ? formatMinutes(vnMinuteOfDay(instant)) : formatDayMonth(day, locale);
}

function Notices({ notices, today }: { notices: MyWorkSide["notices"]; today: Ymd }) {
  const locale = useAppLocale();
  const t = useTranslations("components.myTasks.myTasksSide");
  const allLink = (
    <Link href="/notifications" className={LINK_CLASS}>
      {t("xemTatCa")}
    </Link>
  );
  return (
    <Block title={t("thongBaoMoi")} icon={<Bell size={14} aria-hidden className="text-violet-500" />} action={allLink}>
      {notices === null ? (
        <Failed what={t("thongBao")} />
      ) : notices.length === 0 ? (
        <Hint>{t("banDaDocHetThong")}</Hint>
      ) : (
        <ul className="space-y-1.5">
          {notices.map((notice) => {
            const body = (
              <>
                <span className="w-[40px] shrink-0 tabular-nums text-slate-500">{noticeTime(notice.createdAt, today, locale)}</span>
                <span className="min-w-0 truncate text-slate-800" title={notice.title}>
                  {notice.title}
                </span>
              </>
            );
            const rowClass = "flex min-w-0 items-baseline gap-2 text-[12px]";
            return (
              <li key={notice.id}>
                {notice.link ? (
                  <Link
                    href={notice.link}
                    target={isAbsoluteUrl(notice.link) ? "_blank" : undefined}
                    rel={isAbsoluteUrl(notice.link) ? "noopener noreferrer" : undefined}
                    className={`${rowClass} rounded hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40`}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className={rowClass}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

interface SideProps {
  side: MyWorkSide;
  today: Ymd;
  upcoming: readonly MyWorkEntry[];
  /** Danh sách việc đang tải lại (đổi phạm vi) / lỗi — khối Hạn 7 ngày tới chờ / báo lỗi theo. */
  load: MyTasksLoad;
  onOpen: (entry: MyWorkEntry) => void;
}

export function MyTasksSide({ side, today, upcoming, load, onOpen }: SideProps) {
  const t = useTranslations("components.myTasks.myTasksSide");
  return (
    <aside aria-label={t("homNayCuaBan")} className="space-y-3">
      <TodayEvents events={side.events} today={today} />
      {load === "error" ? (
        <Block title={t("hanTrong7NgayToi")} icon={<CalendarClock size={14} aria-hidden className="text-amber-600" />}>
          <Hint>{t("chuaTaiDuocDanhSach")}</Hint>
        </Block>
      ) : load === "loading" ? (
        <Block title={t("hanTrong7NgayToi")} icon={<CalendarClock size={14} aria-hidden className="text-amber-600" />}>
          <div aria-busy="true" className="space-y-2 py-1">
            <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
          </div>
        </Block>
      ) : (
        <UpcomingDeadlines entries={upcoming} today={today} onOpen={onOpen} />
      )}
      <Notices notices={side.notices} today={today} />
    </aside>
  );
}
