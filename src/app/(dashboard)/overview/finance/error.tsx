"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenError } from "@/components/screen-state";

// Trang chủ Finance (OGS-197) — lỗi cả trang (vd không kiểm được vai) + Thử lại. Lỗi của 1 ô / thẻ chỉ báo trong phần đó (HomeCardRetry).
export default function FinanceHomeError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("components.financeHome");
  const router = useRouter();
  const [retrying, start] = useTransition();
  useEffect(() => {
    console.error("[finance-home] route error:", error);
  }, [error]);
  return (
    <ScreenError
      title={t("pageError")}
      retrying={retrying}
      onRetry={() =>
        start(() => {
          router.refresh();
          reset();
        })
      }
    />
  );
}
