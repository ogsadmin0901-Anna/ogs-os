// Ngôn ngữ giao diện (OGS-73). THUẦN — dùng chung server (request config, server action) + client (nút VI | EN); test: locale.test.ts.
// Không chèn /en vào đường dẫn: ngôn ngữ lấy từ hồ sơ người dùng (User.locale), chưa đăng nhập thì từ cookie, không có thì VI.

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
 * Chọn ngôn ngữ của request: đã đăng nhập → hồ sơ (User.locale) thắng cookie (đăng nhập máy khác vẫn đúng);
 * chưa đăng nhập / hồ sơ trống → cookie; không có → VI.
 */
export function pickLocale(profileLocale: unknown, cookieLocale: unknown): AppLocale {
  if (isAppLocale(profileLocale)) return profileLocale;
  return normalizeLocale(cookieLocale);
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
