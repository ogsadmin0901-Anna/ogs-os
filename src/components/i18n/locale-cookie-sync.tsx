"use client";

import { useEffect } from "react";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, type AppLocale } from "@/i18n/locale";

// OGS-373 AC4: cookie ogs_locale trên máy khác hồ sơ (vd đã bấm EN ở máy khác) → ghi lại cookie theo hồ sơ khi mở trang, để trang đăng
// nhập và các màn đọc cookie hiện đúng ngôn ngữ đã chọn. Server component không ghi được cookie nên việc ghi làm ở đây; giá trị cần ghi
// do layout gốc tính (getLocaleCookieToSync — null = đã khớp / chưa đăng nhập). Chỉ ghi cookie, không bao giờ đổi hồ sơ.
export function LocaleCookieSync({ locale }: { locale: AppLocale | null }) {
  useEffect(() => {
    if (!locale) return;
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
  }, [locale]);
  return null;
}
