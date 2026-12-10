"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { HubError, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { normalizeHubLocale } from "@/lib/company-hub/hub-i18n";

// Company Hub — lỗi + Thử lại (OGS-34). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab, từ khoá).
// Ngôn ngữ = lựa chọn chung VI | EN (OGS-73).

export default function CompanyHubError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = normalizeHubLocale(useLocale());
  useEffect(() => {
    console.error("[company-hub] route error:", error);
  }, [error]);
  return (
    <HubI18nProvider locale={locale}>
      <div onClickCapture={(e) => (e.target as HTMLElement).closest("[data-screen-retry]") && reset()}>
        <HubError />
      </div>
    </HubI18nProvider>
  );
}
