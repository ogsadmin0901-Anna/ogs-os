"use client";

import { useEffect, useSyncExternalStore } from "react";
import { HubError, HubI18nProvider } from "@/components/company-hub/hub-ui";
import { HUB_LOCALE_COOKIE, normalizeHubLocale } from "@/lib/company-hub/hub-i18n";

// Company Hub — lỗi + Thử lại (OGS-34). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab, từ khoá).

const readLocale = () => normalizeHubLocale(document.cookie.match(new RegExp(`(?:^|; )${HUB_LOCALE_COOKIE}=([^;]*)`))?.[1]);
const subscribe = () => () => {};

export default function CompanyHubError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = useSyncExternalStore(subscribe, readLocale, () => "vi" as const);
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
