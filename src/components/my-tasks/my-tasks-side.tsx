"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Bell, CalendarClock, CalendarDays } from "lucide-react";
import { formatDayMonth, formatMinutes, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkSide } from "@/lib/my-work-types";
import { isAbsoluteUrl } from "@/lib/utils";
import { deadlineText } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import type { MyTasksLoad } from "./my-tasks-header";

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
const Failed = ({ what }: { what: string }) => (
  <p role="alert" className="py-1 text-[12px] text-red-600">
    Không tải được {what}. Hãy tải lại trang sau ít phút.
  </p>
);

const hm = (iso: string) => formatMinutes(vnMinuteOfDay(new Date(iso)));

function TodayEvents({ events, today }: { events: MyWorkSide["events"]; today: Ymd }) {
  const calendarLink = (
    <Link href={`/calendar?date=${today}`} className={LINK_CLASS}>
      Mở lịch
    </Link>
  );
  return (
    <Block title="Lịch hôm nay" icon={<CalendarDays size={14} aria-hidden className="text-blue-500" />} action={calendarLink}>
      {events === null ? (
        <Failed what="lịch hôm nay" />
      ) : events.length === 0 ? (
        <Hint>Hôm nay bạn chưa có lịch nào. Mở Calendar để xếp giờ làm việc hoặc tạo cuộc họp.</Hint>
      ) : (
        <ul className="space-y-1.5">
          {events.map((event) => (
            <li key={event.id} className="flex min-w-0 items-baseline gap-2 text-[12px]">
              <span className="w-[76px] shrink-0 tabular-nums text-slate-500">
                {vnYmd(new Date(event.startAt)) === today ? hm(event.startAt) : "Từ hôm qua"}–{hm(event.endAt)}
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
  const shown = entries.slice(0, UPCOMING_LIMIT);
  return (
    <Block title="Hạn trong 7 ngày tới" icon={<CalendarClock size={14} aria-hidden className="text-amber-600" />}>
      {entries.length === 0 ? (
        <Hint>Không có việc nào đến hạn trong 7 ngày tới. Đặt hạn cho việc để theo dõi ở đây.</Hint>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((entry) => (
            <li key={entryKey(entry)} className="flex min-w-0 items-baseline gap-2 text-[12px]">
              <span className={`w-[64px] shrink-0 tabular-nums ${entry.deadline === today ? "font-semibold text-amber-700" : "text-slate-500"}`}>
                {entry.deadline ? deadlineText(entry.deadline, today) : ""}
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
          {entries.length > shown.length && <li className="text-[12px] text-slate-500">và {entries.length - shown.length} việc khác</li>}
        </ul>
      )}
    </Block>
  );
}

function noticeTime(iso: string, today: Ymd): string {
  const instant = new Date(iso);
  const day = vnYmd(instant);
  return day === today ? formatMinutes(vnMinuteOfDay(instant)) : formatDayMonth(day);
}

function Notices({ notices, today }: { notices: MyWorkSide["notices"]; today: Ymd }) {
  const allLink = (
    <Link href="/notifications" className={LINK_CLASS}>
      Xem tất cả
    </Link>
  );
  return (
    <Block title="Thông báo mới" icon={<Bell size={14} aria-hidden className="text-violet-500" />} action={allLink}>
      {notices === null ? (
        <Failed what="thông báo" />
      ) : notices.length === 0 ? (
        <Hint>Bạn đã đọc hết thông báo. Thông báo mới (được giao việc, nhắc tên, chờ duyệt…) sẽ hiện ở đây.</Hint>
      ) : (
        <ul className="space-y-1.5">
          {notices.map((notice) => {
            const body = (
              <>
                <span className="w-[40px] shrink-0 tabular-nums text-slate-500">{noticeTime(notice.createdAt, today)}</span>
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
  return (
    <aside aria-label="Hôm nay của bạn" className="space-y-3">
      <TodayEvents events={side.events} today={today} />
      {load === "error" ? (
        <Block title="Hạn trong 7 ngày tới" icon={<CalendarClock size={14} aria-hidden className="text-amber-600" />}>
          <Hint>Chưa tải được danh sách việc — bấm “Thử lại” ở danh sách.</Hint>
        </Block>
      ) : load === "loading" ? (
        <Block title="Hạn trong 7 ngày tới" icon={<CalendarClock size={14} aria-hidden className="text-amber-600" />}>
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
