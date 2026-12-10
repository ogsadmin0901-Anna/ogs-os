"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ScreenError } from "@/components/screen-state";
import { useTranslations } from "next-intl";

// Lỗi khi tải 1 trang (chưa có số liệu nào) — trạng thái "Lỗi" dùng chung (OGS-63): báo lỗi + Thử lại (tải lại dữ liệu từ máy chủ).
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("app.dashboard.error");
  const router = useRouter();
  useEffect(() => {
    console.error("[dashboard] route error:", error);
  }, [error]);

  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <ScreenError
        className="w-full max-w-xl"
        title={t("daCoLoiXayRa")}
        message={t("trangNayGapSuCo")}
        onRetry={retry}
      />
    </div>
  );
}
