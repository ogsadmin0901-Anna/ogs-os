"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { CALENDAR_TABS, activeCalendarTab, type CalendarTabKey, type CalendarView } from "@/lib/app-shell/v63-frame-model";

// Thanh tab của trang Lịch theo Mockup V6.3 (OGS-214): Tháng (lịch hiện có, /calendar) · Tuần (Công việc tuần, ?view=week) · Board
// (?view=board) · Việc (?view=items) — 2 tab sau "Đang xây dựng" (nội dung ở OGS-208). Giữ ?date và ?person khi đổi tab — đọc từ URL
// hiện tại (lịch ghi lại URL bằng replaceState, useSearchParams theo kịp).
// View cũ bỏ khỏi thanh tab nhưng đường dẫn vẫn mở được (link cũ không lỗi): ?view=tasks (Việc của tôi — mục "Công việc" trên menu,
// OGS-187), ?view=team (Toàn đội), ?view=product (Chi tiết công việc), ?view=waiting (Chờ tôi), ?view=live (Ca live của tôi — OGS-64).
// Mở các view đó thì thanh tab không sáng tab nào.
export type CalendarPageView = CalendarView;

const LABEL_KEY = { calendar: "thang", week: "tuan", board: "board", items: "viec" } as const satisfies Record<CalendarTabKey, string>;

function tabHref(params: URLSearchParams, view: CalendarTabKey): string {
  const next = new URLSearchParams();
  const date = params.get("date");
  const person = params.get("person");
  if (view !== "calendar") next.set("view", view);
  if (date) next.set("date", date);
  if (person) next.set("person", person);
  const qs = next.toString();
  return qs ? `/calendar?${qs}` : "/calendar";
}

export function CalendarViewTabs({ view }: { view: CalendarPageView }) {
  const t = useTranslations("components.calendar.workWeek.calendarViewTabs");
  const params = useSearchParams();
  const navRef = useRef<HTMLElement>(null);
  const active = activeCalendarTab(view);
  // Khung hẹp (tab cuộn ngang): đưa tab đang chọn vào giữa — chỉ cuộn ngang trong thanh tab, không cuộn trang.
  useEffect(() => {
    const nav = navRef.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [view]);
  return (
    <nav ref={navRef} aria-label={t("cheDoXemCalendar")} className={`relative inline-flex ${OS_TAB_BAR_CLASS}`}>
      {CALENDAR_TABS.map((key) => {
        const on = key === active;
        return (
          <Link
            key={key}
            href={tabHref(new URLSearchParams(params.toString()), key)}
            aria-current={on ? "page" : undefined}
            data-calendar-tab={key}
            className={osTabClass(on)}
          >
            {t(LABEL_KEY[key])}
          </Link>
        );
      })}
    </nav>
  );
}
