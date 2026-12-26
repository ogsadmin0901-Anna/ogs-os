// Ngôn ngữ giao diện (OGS-73). THUẦN — dùng chung server (request config, server action) + client; test: locale.test.ts.
// OGS-288 (Anna 26/12, luật 9): giao diện web KHOÁ tiếng Việt cho mọi người — bỏ qua User.locale và cookie ogs_locale đã lưu (ai đang
// lưu "en" cũng tự về VI, không sửa dữ liệu), không còn nút VI | EN. en.json giữ lại để bật lại khi cần (đổi UI_LOCALE_LOCKED).
// pickLocale (hồ sơ → cookie → VI) chỉ còn dùng cho API app di động (để nguyên theo OGS-288 Q3-B).

export const LOCALES = ["vi", "en"] as const;
export type AppLocale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = "vi";

/** OGS-288: ngôn ngữ giao diện web cố định cho mọi người, mọi trang. */
export const UI_LOCALE_LOCKED: AppLocale = "vi";

/** Cookie nhớ ngôn ngữ trên máy (trang đăng nhập đọc khi chưa có phiên). */
export const LOCALE_COOKIE = "ogs_locale";

/** Giờ luôn theo GMT+7 ở cả 2 ngôn ngữ. */
export const APP_TIME_ZONE = "Asia/Ho_Chi_Minh";

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Giá trị lạ / trống → VI. */
export function normalizeLocale(value: unknown): AppLocale {
  return isAppLocale(value) ? value : DEFAULT_LOCALE;
}

/** Ngôn ngữ giao diện web (OGS-288): luôn UI_LOCALE_LOCKED — không đọc hồ sơ / cookie đã lưu (kể cả "en"). */
export function uiLocale(): AppLocale {
  return UI_LOCALE_LOCKED;
}

/**
 * Ngôn ngữ đã lưu của người dùng — CHỈ dùng cho API app di động (OGS-288 Q3-B: để nguyên), giao diện web dùng uiLocale.
 * Đã đăng nhập → hồ sơ (User.locale) thắng cookie (đăng nhập máy khác vẫn đúng);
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
