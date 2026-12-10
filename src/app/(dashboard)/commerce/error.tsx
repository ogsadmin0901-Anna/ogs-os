"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { ScreenError } from "@/components/screen-state";
import { ct } from "@/lib/commerce/commerce-i18n";
import { parseCommerceLocale } from "@/lib/commerce/commerce-locale";

// Commerce — lỗi + Thử lại (OGS-80). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab + bộ lọc).

export default function CommerceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const locale = parseCommerceLocale(useLocale());
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error("[commerce] route error:", error);
  }, [error]);
  return (
    <ScreenError
      message={ct("page.loadError", undefined, locale)}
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
