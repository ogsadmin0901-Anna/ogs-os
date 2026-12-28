"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenLoading } from "@/components/screen-state";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";

// OGS-350 — máy tính (> 900px) không còn tab Lịch riêng: link cũ của tab Lịch W14 (/calendar, ?date=, ?view=week, /spaces/:id/calendar,
// "Mở trong Lịch" ở chi tiết việc…) mở trang Công việc ở chế độ Lịch, giữ ngày / Tháng · Tuần (`href` — workCalendarHref). Máy chủ không
// biết cỡ màn nên đổi ở trình duyệt: khung rộng chỉ thấy khung chờ rồi chuyển; điện thoại giữ tab Lịch W14 như cũ.

export function DesktopCalendarRedirect({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  const t = useTranslations("app.dashboard.calendar.page");
  useEffect(() => {
    if (!window.matchMedia(MY_WORK_MOBILE_QUERY).matches) router.replace(href);
  }, [href, router]);
  return (
    <>
      <div className="min-[901px]:hidden">{children}</div>
      <div className="hidden min-[901px]:block" data-calendar-desktop-redirect>
        <ScreenLoading variant="page" label={t("dangMoLichCongViec")} />
      </div>
    </>
  );
}
