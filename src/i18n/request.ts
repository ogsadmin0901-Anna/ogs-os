import { cache } from "react";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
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

const profileLocale = cache(async (): Promise<string | null> => {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!isId(userId)) return null;
    const user = await db.user.findUnique({ where: { id: userId }, select: { locale: true } });
    return user?.locale ?? null;
  } catch {
    return null;
  }
});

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
