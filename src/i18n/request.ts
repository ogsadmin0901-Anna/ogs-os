import { cache } from "react";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { getMyProfilePrefs } from "@/lib/profile-prefs";
import { APP_TIME_ZONE, LOCALE_COOKIE, pickLocale, withFallback, type AppLocale, type MessageTree } from "./locale";
import vi from "../../messages/vi.json";
import en from "../../messages/en.json";

// Cấu hình next-intl cho mỗi request (OGS-73) — không có /en trên đường dẫn.
// Đã đăng nhập → User.locale (hồ sơ, đăng nhập máy khác vẫn đúng); chưa đăng nhập / lỗi đọc → cookie; không có → VI.

const MESSAGES: Record<AppLocale, MessageTree> = {
  vi: vi as MessageTree,
  // Thiếu khoá ở EN → hiện bản VI.
  en: withFallback(en as MessageTree, vi as MessageTree),
};

// Đọc chung 1 lần / request với theme (OGS-184) — src/lib/profile-prefs.ts.
const profileLocale = async (): Promise<string | null> => (await getMyProfilePrefs())?.locale ?? null;

/** Ngôn ngữ của request hiện tại (server component / server action). */
export const getAppLocale = cache(async (): Promise<AppLocale> => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  return pickLocale(await profileLocale(), cookieLocale);
});

export default getRequestConfig(async () => {
  const locale = await getAppLocale();
  return {
    locale,
    messages: MESSAGES[locale],
    timeZone: APP_TIME_ZONE,
  };
});
