// Ngôn ngữ giao diện (OGS-73). THUẦN — dùng chung server (request config, server action) + client (nút VI | EN); test: locale.test.ts.
// OGS-373 (Anna 28/12): mọi người dùng có nút VI | EN, mặc định VI. Web và API app cùng 1 luật (pickLocale): đã đăng nhập → hồ sơ
// (User.locale) → cookie ogs_locale → VI. Cookie chỉ là dự phòng, được ghi lại cho khớp hồ sơ (localeCookieToSync); hồ sơ CHỈ đổi khi
// người dùng bấm nút (setMyLocale) — không bao giờ chép cookie vào hồ sơ (nguyên nhân lỗi cũ "lúc VI lúc EN").

export const LOCALES = ["vi", "en"] as const;
export type AppLocale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = "vi";

/** Cookie nhớ ngôn ngữ trên máy (trang đăng nhập đọc khi chưa có phiên). */
export const LOCALE_COOKIE = "ogs_locale";
/** Cookie sống 1 năm. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Giờ luôn theo GMT+7 ở cả 2 ngôn ngữ. */
export const APP_TIME_ZONE = "Asia/Ho_Chi_Minh";

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Giá trị lạ / trống → VI. */
export function normalizeLocale(value: unknown): AppLocale {
  return isAppLocale(value) ? value : DEFAULT_LOCALE;
}

/**
 * Ngôn ngữ của request (web + API app di động — OGS-373):
 * đã đăng nhập → hồ sơ (User.locale) thắng cookie (đăng nhập máy khác vẫn đúng); chưa đăng nhập / hồ sơ trống → cookie; không có → VI.
 */
export function pickLocale(profileLocale: unknown, cookieLocale: unknown): AppLocale {
  if (isAppLocale(profileLocale)) return profileLocale;
  return normalizeLocale(cookieLocale);
}

/**
 * Cookie cần ghi lại để khớp hồ sơ (OGS-373 AC4) — null = không cần ghi. Chỉ khi đã đăng nhập (có hồ sơ hợp lệ) và cookie khác hồ sơ.
 * Chiều ngược lại (cookie → hồ sơ) KHÔNG có: hồ sơ chỉ đổi khi người dùng bấm VI | EN.
 */
export function localeCookieToSync(profileLocale: unknown, cookieLocale: unknown): AppLocale | null {
  if (!isAppLocale(profileLocale)) return null;
  return cookieLocale === profileLocale ? null : profileLocale;
}

/** Mã ngôn ngữ cho Intl (định dạng ngày / số). */
export function intlLocaleOf(locale: AppLocale): string {
  return locale === "en" ? "en-US" : "vi-VN";
}

type MessageTree = { [key: string]: string | MessageTree };

/**
 * Bản dịch khi chạy thật: thiếu khoá ở ngôn ngữ đang dùng thì lấy bản VI (test CI đã chặn lệch khoá — đây chỉ là lưới an toàn).
 */
export function withFallback(primary: MessageTree, fallback: MessageTree): MessageTree {
  const out: MessageTree = { ...fallback };
  for (const [key, value] of Object.entries(primary)) {
    const base = fallback[key];
    out[key] =
      typeof value === "object" && value !== null && typeof base === "object" && base !== null ? withFallback(value, base) : value;
  }
  return out;
}

/** Danh sách khoá dạng "a.b.c" của một cây bản dịch (test so khoá vi ↔ en). */
export function flattenKeys(tree: MessageTree, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null) keys.push(...flattenKeys(value, path));
    else keys.push(path);
  }
  return keys;
}

export type { MessageTree };
