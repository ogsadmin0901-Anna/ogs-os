"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ScreenError, ScreenLoading } from "@/components/screen-state";

/** Khung xám quá lâu (máy chủ đã tự dừng ở 15 giây — page.tsx; đây là chốt chặn cuối khi mạng treo) → báo lỗi + Thử lại. */
const STUCK_AFTER_MS = 20_000;

// OGS-291: khung xám của trang Thông báo — như khung chờ chung, nhưng không đứng mãi: quá 20 giây hiện câu báo ngắn + Thử lại (tải lại
// hẳn trang, giữ chip đang chọn trên URL).
export default function NotificationsLoading() {
  const t = useTranslations("app.dashboard.notifications.error");
  const tLoading = useTranslations("app.dashboard.loading");
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!stuck) return <ScreenLoading variant="page" rows={6} label={tLoading("dangTaiTrang")} className="pt-1" />;
  const retry = () => {
    // URL đã sang trang Thông báo (hoặc trang con /notifications/send) → tải lại đúng URL; chưa sang → mở trang Thông báo.
    if (window.location.pathname.startsWith("/notifications")) window.location.reload();
    else window.location.assign("/notifications");
  };
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <ScreenError className="w-full max-w-xl" title={t("taiQuaLau")} message={t("bamThuLai")} onRetry={retry} />
    </div>
  );
}
