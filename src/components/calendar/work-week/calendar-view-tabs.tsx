"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarDays, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// 4 tab của trang Calendar: "Lịch" (như cũ) · "Công việc tuần" (?view=week) · "My Tasks" (?view=tasks — trang
// /my-tasks cũ gộp vào đây, /my-tasks chuyển hướng tới) · "Theo sản phẩm" (?view=product&product=<id>). Giữ ?date và ?person
// khi đổi tab — đọc từ URL hiện tại (lịch ghi lại URL bằng replaceState, useSearchParams theo kịp); ?group= của My Tasks và
// ?product= của tab sản phẩm chỉ thuộc tab đó → bỏ khi đổi tab. Tab "Phân bổ thời gian" đã bỏ (owner 2026-10-30) — biểu đồ
// "Theo tuần và loại việc" nằm trong Công việc tuần. "Toàn đội" (?view=team — src/components/calendar/team-week):
// công việc tuần của mọi người, mỗi người 1 dòng.

// QMSDEV-63: thanh tab = Calendar · Toàn đội · Chi tiết công việc (= "Theo sản phẩm" cũ). "Công việc
// tuần" (?view=week) và "My Tasks" (?view=tasks) ẩn khỏi thanh tab nhưng URL cũ vẫn mở được (Toàn đội → bấm 1 người).
// "Chờ tôi" (?view=waiting — src/lib/waiting): việc Agent làm xong phần mình, đang chờ người xem xử lý (owner 2026-11-18: không để ngoài menu).
// OGS-4: thanh tab chỉ còn Calendar · Toàn đội. "Chờ tôi" (?view=waiting — thông báo "Bạn có N việc đang chờ" trỏ tới) và
// "Chi tiết công việc" (?view=product) ẩn khỏi thanh tab nhưng URL vẫn mở được như cũ.
// OGS-64: "Ca live của tôi" (?view=live) — check-in trên điện thoại; ẩn khỏi thanh tab, mở từ Việc của tôi (điện thoại).
export type CalendarPageView = "calendar" | "week" | "team" | "tasks" | "product" | "waiting" | "live";

const TABS = (t: Translate): { key: CalendarPageView; label: string; icon: typeof CalendarDays }[] => ([
  { key: "calendar", label: t("calendar"), icon: CalendarDays },
  { key: "team", label: t("toanDoi"), icon: Users },
]);

function tabHref(params: URLSearchParams, view: CalendarPageView): string {
  const next = new URLSearchParams();
  const date = params.get("date");
  const person = params.get("person");
  if (view !== "calendar") next.set("view", view);
  if (date) next.set("date", date);
  if (person) next.set("person", person);
  const product = params.get("product");
  if (view === "product" && product) next.set("product", product);
  const qs = next.toString();
  return qs ? `/calendar?${qs}` : "/calendar";
}

export function CalendarViewTabs({ view }: { view: CalendarPageView }) {
  const t = useTranslations("components.calendar.workWeek.calendarViewTabs");
  const params = useSearchParams();
  const navRef = useRef<HTMLElement>(null);
  // Khung hẹp (tab cuộn ngang): đưa tab đang chọn vào giữa — chỉ cuộn ngang trong thanh tab, không cuộn trang.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, [view]);
  return (
    <nav ref={navRef} aria-label={t("cheDoXemCalendar")} className="relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
      {TABS(t).map(({ key, label, icon: Icon }) => {
        const active = key === view;
        return (
          <Link
            key={key}
            href={tabHref(new URLSearchParams(params.toString()), key)}
            aria-current={active ? "page" : undefined}
            data-calendar-tab={key}
            className={`inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[13px] sm:px-3 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
              active ? "bg-white text-blue-700 shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
            }`}
          >
            <Icon size={14} aria-hidden className="hidden sm:block" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
