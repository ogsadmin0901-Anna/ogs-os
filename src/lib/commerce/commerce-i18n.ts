import vi from "./messages/vi.json";
import en from "./messages/en.json";

// Chữ song ngữ của Commerce Operations (OGS-80 / OGS-81). Chưa có bộ song ngữ chung (OGS-73) → để riêng ở messages/{vi,en}.json; khi OGS-73
// gộp thì chuyển sang chỗ chung. THUẦN — dùng được ở server lẫn client. Test quét khoá: commerce-i18n.test.ts.
// Mặc định tiếng Việt; `locale` = ngôn ngữ chung VI | EN của người dùng (OGS-73) — commerce-locale.ts.

export type CommerceLocale = "vi" | "en";
export type CommerceMsgKey = keyof typeof vi;

const DICTS: Record<CommerceLocale, Record<string, string>> = { vi, en };

/** Chữ theo khoá, thay {tên} bằng giá trị trong `vars`. Khoá thiếu ở en → lấy vi. */
export function ct(key: CommerceMsgKey, vars?: Readonly<Record<string, string | number>>, locale: CommerceLocale = "vi"): string {
  const raw = DICTS[locale][key] ?? vi[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Khoá có tồn tại (cho khoá ghép động, vd "log.action." + action). */
export function isCommerceMsgKey(key: string): key is CommerceMsgKey {
  return Object.prototype.hasOwnProperty.call(vi, key);
}

export const COMMERCE_MESSAGES = { vi, en } as const;
