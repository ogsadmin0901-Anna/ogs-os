"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { setActionErrorLocalizer } from "@/lib/action-error";
import { createServerErrorMatcher, localizeServerText, SERVER_ERRORS_NS } from "@/i18n/server-errors";
import type { Translate } from "@/i18n/translate";

/**
 * Câu lỗi server (ActionError / lỗi trả về) theo ngôn ngữ người dùng (OGS-130): nạp bảng câu gốc (import động, sau khi trang đã
 * hiện) rồi đăng ký hàm dịch cho actionErrorMessage. Gắn 1 lần ở layout gốc, trong NextIntlClientProvider.
 */
export function ServerErrorLocalizer() {
  const t = useTranslations(SERVER_ERRORS_NS);
  useEffect(() => {
    let alive = true;
    import("@/i18n/server-error-sources").then(({ SERVER_ERROR_SOURCES }) => {
      if (!alive) return;
      const match = createServerErrorMatcher(SERVER_ERROR_SOURCES);
      setActionErrorLocalizer((text) => localizeServerText(text, match, t as unknown as Translate));
    });
    return () => {
      alive = false;
      setActionErrorLocalizer(null);
    };
  }, [t]);
  return null;
}
