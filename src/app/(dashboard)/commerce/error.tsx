"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScreenError } from "@/components/screen-state";
import { ct } from "@/lib/commerce/commerce-i18n";
import { COMMERCE_LOCALE_COOKIE, parseCommerceLocale } from "@/lib/commerce/commerce-locale";

// Commerce — lỗi + Thử lại (OGS-80). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab + bộ lọc).
function cookieLocale() {
  if (typeof document === "undefined") return "vi" as const;
  const m = document.cookie.match(new RegExp(`(?:^|; )${COMMERCE_LOCALE_COOKIE}=([^;]*)`));
  return parseCommerceLocale(m?.[1]);
}

export default function CommerceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error("[commerce] route error:", error);
  }, [error]);
  return (
    <ScreenError
      message={ct("page.loadError", undefined, cookieLocale())}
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
