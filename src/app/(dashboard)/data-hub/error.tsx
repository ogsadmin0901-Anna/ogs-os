"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { ScreenError } from "@/components/screen-state";
import { dt, parseDataHubLocale } from "@/lib/data-hub/data-hub-i18n";

// Data Hub — lỗi + Thử lại (OGS-83). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab).
export default function DataHubError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const locale = parseDataHubLocale(useLocale());
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error("[data-hub] route error:", error);
  }, [error]);
  return (
    <ScreenError
      message={dt("page.loadError", undefined, locale)}
      retrying={pending}
      onRetry={() =>
        startTransition(() => {
          router.refresh();
          reset();
        })
      }
    />
  );
}
