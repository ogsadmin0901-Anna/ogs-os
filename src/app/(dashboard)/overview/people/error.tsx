"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenError } from "@/components/screen-state";

// Trang chủ People (OGS-198) — lỗi cả trang (vd không kiểm được vai) + Thử lại. Lỗi của 1 phần chỉ báo trong phần đó (PeopleHomeRetry).
export default function PeopleHomeError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("components.peopleHome");
  const router = useRouter();
  const [retrying, start] = useTransition();
  useEffect(() => {
    console.error("[people-home] route error:", error);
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
