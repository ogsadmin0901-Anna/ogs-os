import { cache } from "react";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { getMyProfilePrefs } from "@/lib/profile-prefs";
import { APP_TIME_ZONE, LOCALE_COOKIE, isAppLocale, pickLocale, uiLocale, withFallback, type AppLocale, type MessageTree } from "./locale";
import vi from "../../messages/vi.json";
import en from "../../messages/en.json";

// Cấu hình next-intl cho mỗi request (OGS-73) — không có /en trên đường dẫn.
// OGS-288: giao diện web luôn tiếng Việt (uiLocale) — không đọc User.locale / cookie ogs_locale nữa. Chỉ khi chỗ gọi truyền ngôn ngữ
// rõ ràng (getTranslations({ locale }) — API app di động: GET /me, cảnh báo CEO) mới dùng ngôn ngữ đó (để nguyên, OGS-288 Q3-B).

const MESSAGES: Record<AppLocale, MessageTree> = {
  vi: vi as MessageTree,
  // Thiếu khoá ở EN → hiện bản VI.
  en: withFallback(en as MessageTree, vi as MessageTree),
};

// Đọc chung 1 lần / request với theme (OGS-184) — src/lib/profile-prefs.ts.
const profileLocale = async (): Promise<string | null> => (await getMyProfilePrefs())?.locale ?? null;

/** Ngôn ngữ giao diện của request hiện tại (server component / server action) — OGS-288: luôn VI. */
export const getAppLocale = cache(async (): Promise<AppLocale> => uiLocale());

/**
 * Ngôn ngữ đã lưu của người gọi (hồ sơ → cookie → VI) — CHỈ cho API app di động (OGS-288 Q3-B: để nguyên như trước), truyền vào
 * getTranslations({ locale }). Giao diện web không dùng.
 */
export const getStoredLocale = cache(async (): Promise<AppLocale> => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  return pickLocale(await profileLocale(), cookieLocale);
});

export default getRequestConfig(async ({ locale: explicit }) => {
  const locale = isAppLocale(explicit) ? explicit : await getAppLocale();
  return {
    locale,
    messages: MESSAGES[locale],
    timeZone: APP_TIME_ZONE,
  };
});
