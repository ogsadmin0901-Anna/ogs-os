"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenError } from "@/components/screen-state";

// OGS-291: trang Thông báo tải lỗi / quá thời gian chờ (page.tsx — withTimeout) → câu báo ngắn + Thử lại (tải lại dữ liệu máy chủ của
// đúng URL, giữ chip đang chọn).
export default function NotificationsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("app.dashboard.notifications.error");
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  useEffect(() => {
    console.error("[notifications] route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <ScreenError
        className="w-full max-w-xl"
        title={t("khongTaiDuocThongBao")}
        message={t("bamThuLai")}
        retrying={retrying}
        onRetry={() =>
          startRetry(() => {
            router.refresh();
            reset();
          })
        }
      />
    </div>
  );
}
