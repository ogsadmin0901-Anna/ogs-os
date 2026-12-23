"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { CALENDAR_TABS, activeCalendarTab, parseCalendarView, type CalendarTabKey, type CalendarView } from "@/lib/app-shell/v63-frame-model";

// Thanh tab của trang Lịch theo Mockup V6.3 (OGS-214): Tháng (/calendar) · Tuần (?view=week) · Board (?view=board) · Việc (?view=items) —
// nội dung W14 ở OGS-208 (src/components/calendar/w14). Giữ ?date và ?person khi đổi tab — đọc từ URL hiện tại.
// OGS-208: đang ở 1 trong 4 tab → đổi tab bằng history.pushState (không gọi lại máy chủ, bộ lọc của trang giữ nguyên — nội dung đọc tab từ
// useSearchParams); đang ở view cũ → điều hướng thường.
// View cũ bỏ khỏi thanh tab nhưng đường dẫn vẫn mở được (link cũ không lỗi): ?view=hours (lưới giờ cũ), ?view=work-week (Công việc tuần
// cũ), ?view=tasks (Việc của tôi — mục "Công việc" trên menu, OGS-187), ?view=team (Toàn đội), ?view=product (Chi tiết công việc),
// ?view=waiting (Chờ tôi), ?view=live (Ca live của tôi — OGS-64). Mở các view đó thì thanh tab không sáng tab nào.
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

export function CalendarViewTabs({ view: serverView }: { view: CalendarPageView }) {
  const t = useTranslations("components.calendar.workWeek.calendarViewTabs");
  const params = useSearchParams();
  const navRef = useRef<HTMLElement>(null);
  // Sau pushState (đổi tab tại chỗ) prop từ máy chủ đã cũ → đọc tab từ URL; URL chưa có (lần render đầu) thì theo máy chủ.
  const view = params.has("view") || serverView !== "calendar" ? parseCalendarView(params.get("view")) : serverView;
  const active = activeCalendarTab(view);
  // Khung hẹp (tab cuộn ngang): đưa tab đang chọn vào giữa — chỉ cuộn ngang trong thanh tab, không cuộn trang.
  useEffect(() => {
    const nav = navRef.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [view]);
  return (
    <nav
      ref={navRef}
      aria-label={t("cheDoXemCalendar")}
      // OGS-229 (cùng CSS OGS-227): 1 hàng, chỉ vuốt ngang — không trôi dọc (tab có -mb-px), vuốt không kéo trang.
      className={`relative inline-flex ${OS_TAB_BAR_CLASS} flex-nowrap overflow-y-hidden overscroll-x-contain touch-pan-x`}
    >
      {CALENDAR_TABS.map((key) => {
        const on = key === active;
        const href = tabHref(new URLSearchParams(params.toString()), key);
        return (
          <Link
            key={key}
            href={href}
            onClick={(e) => {
              if (active === null || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              if (!on) window.history.pushState(null, "", href);
            }}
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
