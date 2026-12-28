import { cache } from "react";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { db } from "@/lib/db";
import { getMyProfilePrefs } from "@/lib/profile-prefs";
import { APP_TIME_ZONE, LOCALE_COOKIE, isAppLocale, localeCookieToSync, pickLocale, withFallback, type AppLocale, type MessageTree } from "./locale";
import vi from "../../messages/vi.json";
import en from "../../messages/en.json";

// Cấu hình next-intl cho mỗi request (OGS-73) — không có /en trên đường dẫn.
// OGS-373: đã đăng nhập → User.locale (hồ sơ, đăng nhập máy khác vẫn đúng); chưa đăng nhập / lỗi đọc → cookie ogs_locale; không có → VI.
// Web và API app di động (GET /me, cảnh báo CEO) cùng luật này. Chỗ gọi truyền ngôn ngữ rõ ràng (getTranslations({ locale })) thì dùng
// ngôn ngữ đó.

const MESSAGES: Record<AppLocale, MessageTree> = {
  vi: vi as MessageTree,
  // Thiếu khoá ở EN → hiện bản VI.
  en: withFallback(en as MessageTree, vi as MessageTree),
};

// Đọc chung 1 lần / request với theme (OGS-184) — src/lib/profile-prefs.ts.
const profileLocale = async (): Promise<string | null> => (await getMyProfilePrefs())?.locale ?? null;

const cookieLocale = async (): Promise<string | undefined> => (await cookies()).get(LOCALE_COOKIE)?.value;

/** Ngôn ngữ của request hiện tại (server component / server action / API app): hồ sơ → cookie → VI. */
export const getAppLocale = cache(async (): Promise<AppLocale> => pickLocale(await profileLocale(), await cookieLocale()));

/**
 * Ngôn ngữ đã lưu của 1 người cụ thể (API app di động — phiên có thể là token app, không qua auth() của web): hồ sơ → cookie → VI.
 * Cùng luật với giao diện web.
 */
export async function getUserLocale(userId: string): Promise<AppLocale> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { locale: true } }).catch(() => null);
  return pickLocale(user?.locale, await cookieLocale());
}

/**
 * Cookie ogs_locale cần ghi lại cho khớp hồ sơ (OGS-373 AC4) — null = đã khớp / chưa đăng nhập. Layout gốc đưa giá trị này cho
 * LocaleCookieSync ghi trên máy (server component không ghi được cookie). Không bao giờ ghi ngược cookie vào hồ sơ.
 */
export const getLocaleCookieToSync = cache(async (): Promise<AppLocale | null> =>
  localeCookieToSync(await profileLocale(), await cookieLocale()),
);

export default getRequestConfig(async ({ locale: explicit }) => {
  const locale = isAppLocale(explicit) ? explicit : await getAppLocale();
  return {
    locale,
    messages: MESSAGES[locale],
    timeZone: APP_TIME_ZONE,
  };
});
